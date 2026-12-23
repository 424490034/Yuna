/**
 * marketTranslate — 市场列表与详情翻译状态（缓存、批量请求、失败回落原文）。
 * 缓存键为 `${locale}:${text}`；失败同样写入原文，避免重复请求。
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useRequest } from '../../../vendor/renderer/packages/ide/src/hooks/useRequest';
import { NodeIPCServerUrl } from '../../../vendor/renderer/packages/ide/src/consts/request';

/** 翻译语种（origin=原文） */
export type MarketTranslateLocale = 'origin' | 'zh-CN' | 'en';

/** 单条文本的翻译状态 */
export type MarketTranslationState = 'origin' | 'pending' | 'done' | 'failed';

/** 单条待翻译文本 */
export interface MarketTranslateItem {
	/** 翻译结果映射键 */
	key: string;
	/** 原文 */
	text: string;
}

/** 翻译 hook / context 对外能力 */
export interface MarketTranslateApi {
	/** 当前语种 */
	locale: MarketTranslateLocale;
	/** 是否正在请求译文 */
	translating: boolean;
	/** 切换语种 */
	setLocale: (locale: MarketTranslateLocale) => void;
	/** 查询单条译文（miss 回落原文并异步补拉） */
	translateText: (key: string, text: string) => string;
	/** 批量查询译文映射（miss 回落原文并异步补拉） */
	translateItems: (items: MarketTranslateItem[]) => Record<string, string>;
	/** 查询单条翻译状态（用于区分在途/失败/已完成） */
	getTranslationState: (key: string, text: string) => MarketTranslationState;
}

/** 翻译接口响应 */
interface TranslateResponse {
	/** 接口是否成功 */
	ok: boolean;
	/** key → 译文映射 */
	translations: Record<string, string>;
}

/** 翻译接口请求体 */
interface TranslateRequest {
	/** 待翻译条目 */
	texts: MarketTranslateItem[];
	/** 目标语种 */
	targetLocale: 'zh-CN' | 'en';
}

/** 待发翻译条目 */
interface PendingTranslateEntry {
	/** 结果映射键 */
	key: string;
	/** 原文 */
	text: string;
	/** 目标语种 */
	locale: 'zh-CN' | 'en';
	/** 缓存键 */
	fullKey: string;
}

/** 单次批量上限（条） */
const TRANSLATE_BATCH_SIZE = 40;

/** 失败重试冷却（毫秒）：避免失败后立即重渲染造成请求风暴 */
const TRANSLATE_RETRY_COOLDOWN_MS = 10_000;

/** 翻译请求超时（毫秒）：长 README 需多批模型调用，默认 30s 会被 axios 中止 */
const TRANSLATE_REQUEST_TIMEOUT_MS = 180_000;

/** 原文映射（无 context 时的兜底实现） */
function identityTranslateItems(items: MarketTranslateItem[]): Record<string, string> {
	const output: Record<string, string> = {};
	for (const item of items) {
		output[item.key] = item.text;
	}
	return output;
}

/** 默认 context（未包 Provider 时保持原文） */
const DEFAULT_MARKET_TRANSLATE_API: MarketTranslateApi = {
	locale: 'origin',
	translating: false,
	setLocale: () => undefined,
	translateText: (_key, text) => text,
	translateItems: identityTranslateItems,
	getTranslationState: () => 'origin',
};

/** 市场翻译 context（面板持有 hook，列表消费译文映射） */
export const MarketTranslateContext = createContext<MarketTranslateApi>(
	DEFAULT_MARKET_TRANSLATE_API,
);

/** 消费市场翻译 context */
export function useMarketTranslateContext(): MarketTranslateApi {
	return useContext(MarketTranslateContext);
}

/** 市场翻译状态 hook */
export function useMarketTranslate(): MarketTranslateApi {
	// info 当前语种
	const [locale, setLocaleState] = useState<MarketTranslateLocale>('origin');
	// info 是否正在请求译文
	const [translating, setTranslating] = useState(false);
	// info 译文缓存（key: `${locale}:${text}`；引用变化驱动重新渲染）
	const [cache, setCache] = useState<Map<string, string>>(() => new Map());
	// info 待发送条目（key 为缓存键）
	const pendingRef = useRef<Map<string, PendingTranslateEntry>>(new Map());
	// info 请求中的缓存键，避免同一文本重复入队
	const inflightRef = useRef<Set<string>>(new Set());
	// info 是否已排入微任务刷新
	const flushScheduledRef = useRef(false);
	// info 是否有 flush 正在执行（串行守卫，避免并发取消请求）
	const runningRef = useRef(false);
	// info 执行期间收到的新刷新请求
	const rerunRef = useRef(false);
	// info 失败条目（缓存键 → 失败时间），冷却期内不再自动重试
	const failedRef = useRef<Map<string, number>>(new Map());
	// info 失败状态快照（驱动渲染与状态查询，引用变化触发重算）
	const [failedState, setFailedState] = useState<Map<string, number>>(() => new Map());
	// info 挂载状态，卸载后禁止 setState
	const mountedRef = useRef(true);
	// info 最新刷新函数（供微任务回调读取，避免循环依赖）
	const flushRef = useRef<() => void>(() => undefined);

	// info 翻译接口（手动触发；关闭 autoCancel，避免并发 flush 取消在途请求）
	const [, fetchTranslate] = useRequest<TranslateResponse, TranslateRequest>(
		{ url: NodeIPCServerUrl.IdeTranslate, method: 'post' },
		{ manual: true, autoCancel: false },
	);

	// info 卸载时标记并清空待发送队列（setup 重置以兼容 StrictMode 重挂载）
	useEffect(() => {
		mountedRef.current = true;
		// info 固定本次挂载对应的待发送队列引用，供清理函数使用
		const pending = pendingRef.current;
		return () => {
			mountedRef.current = false;
			pending.clear();
		};
	}, []);

	/** 排入微任务执行刷新（同一轮渲染内多次 miss 只触发一次） */
	const scheduleFlush = useCallback(() => {
		if (flushScheduledRef.current) {
			return;
		}
		flushScheduledRef.current = true;
		void Promise.resolve().then(() => flushRef.current());
	}, []);

	/** 按语种分组批量请求译文；失败、取消或缺失 key 一律视为 miss（不落缓存，可重试） */
	const runFlush = useCallback(async () => {
		flushScheduledRef.current = false;
		// info 卸载后到达的回调直接丢弃
		if (!mountedRef.current) {
			pendingRef.current.clear();
			return;
		}
		// info 串行守卫：同一时刻只允许一个 flush，后续请求排队等待
		if (runningRef.current) {
			rerunRef.current = true;
			return;
		}
		runningRef.current = true;
		if (mountedRef.current) {
			setTranslating(true);
		}
		// info 本轮解析结果（仅成功译文，批量结束后一次性合并进缓存）
		const resolved = new Map<string, string>();
		// info 本轮失败条目（不落缓存，冷却期内不自动重试）
		const failed = new Set<string>();
		try {
			const entries = Array.from(pendingRef.current.values());
			pendingRef.current.clear();
			if (entries.length === 0) {
				return;
			}
			for (const entry of entries) {
				inflightRef.current.add(entry.fullKey);
			}
			try {
				// info 按目标语种分组，组内再按批量上限切分
				const groups = new Map<'zh-CN' | 'en', PendingTranslateEntry[]>();
				for (const entry of entries) {
					const list = groups.get(entry.locale) ?? [];
					list.push(entry);
					groups.set(entry.locale, list);
				}
				for (const [targetLocale, list] of groups) {
					for (let index = 0; index < list.length; index += TRANSLATE_BATCH_SIZE) {
						const batch = list.slice(index, index + TRANSLATE_BATCH_SIZE);
						let response: TranslateResponse | null = null;
						try {
							const result = await fetchTranslate({
								data: {
									texts: batch.map((entry) => ({ key: entry.key, text: entry.text })),
									targetLocale,
								},
								timeout: TRANSLATE_REQUEST_TIMEOUT_MS,
							});
							response = result?.data ?? null;
						} catch {
							// info 网络或服务异常：整批 miss，不写缓存，保留原文待下次重试
							response = null;
						}
						// info 接口失败或响应缺失（含请求被取消）一律不落缓存
						if (!response || response.ok !== true) {
							for (const entry of batch) {
								failed.add(entry.fullKey);
							}
							continue;
						}
						const translations = response.translations ?? {};
						for (const entry of batch) {
							const translated = translations[entry.key];
							// info 缺失或空译文视为 miss，保留原文并允许冷却后重试
							if (typeof translated === 'string' && translated.trim()) {
								resolved.set(entry.fullKey, translated);
								failedRef.current.delete(entry.fullKey);
							} else {
								failed.add(entry.fullKey);
							}
						}
					}
				}
			} finally {
				for (const entry of entries) {
					inflightRef.current.delete(entry.fullKey);
				}
				// info 记录失败时间，冷却期内 translateText 不再入队
				const failedAt = Date.now();
				for (const key of failed) {
					failedRef.current.set(key, failedAt);
				}
				// info 失败快照驱动渲染，确保未译提示及时出现
				if (mountedRef.current && failed.size > 0) {
					setFailedState((previous) => {
						const next = new Map(previous);
						for (const key of failed) {
							next.set(key, failedAt);
						}
						return next;
					});
				}
			}
		} finally {
			runningRef.current = false;
			if (mountedRef.current) {
				if (resolved.size > 0) {
					setCache((previous) => {
						const next = new Map(previous);
						for (const [key, value] of resolved) {
							next.set(key, value);
						}
						return next;
					});
				}
				setTranslating(false);
				// info 等待期间新增的条目继续补拉
				if (rerunRef.current || pendingRef.current.size > 0) {
					rerunRef.current = false;
					scheduleFlush();
				}
			}
		}
	}, [fetchTranslate, scheduleFlush]);

	// info 持续同步最新刷新函数
	useEffect(() => {
		flushRef.current = () => {
			void runFlush();
		};
	}, [runFlush]);

	/** 切换语种（清理失败冷却，允许换语种后重试） */
	const setLocale = useCallback((next: MarketTranslateLocale) => {
		setLocaleState(next);
		failedRef.current.clear();
		setFailedState(new Map());
		if (next === 'origin') {
			setTranslating(false);
		}
	}, []);

	/** 单条译文查询：命中直接返回，miss 回落原文并异步补拉 */
	const translateText = useCallback(
		(key: string, text: string) => {
			if (locale === 'origin' || !text) {
				return text;
			}
			const fullKey = `${locale}:${text}`;
			const cached = cache.get(fullKey);
			if (cached !== undefined) {
				return cached;
			}
			// info 失败冷却期内直接回落原文，避免失败后重渲染触发请求风暴
			const failedAt = failedRef.current.get(fullKey);
			if (failedAt !== undefined) {
				if (Date.now() - failedAt < TRANSLATE_RETRY_COOLDOWN_MS) {
					return text;
				}
				failedRef.current.delete(fullKey);
			}
			if (!inflightRef.current.has(fullKey)) {
				pendingRef.current.set(fullKey, { key, text, locale, fullKey });
				scheduleFlush();
			}
			return text;
		},
		[locale, cache, scheduleFlush],
	);

	/** 批量译文查询：逐条复用单条缓存逻辑 */
	const translateItems = useCallback(
		(items: MarketTranslateItem[]) => {
			const output: Record<string, string> = {};
			for (const item of items) {
				output[item.key] = translateText(item.key, item.text);
			}
			return output;
		},
		[translateText],
	);

	/**
	 * 单条翻译状态查询：
	 * - origin：未选择目标语种
	 * - done：已取得译文（即使译文与原文相同，也视为完成）
	 * - failed：请求失败/被取消且在冷却期内
	 * - pending：已入队或在途，或当前有 flush 正在执行
	 */
	const getTranslationState = useCallback(
		(key: string, text: string): MarketTranslationState => {
			if (locale === 'origin' || !text) {
				return 'origin';
			}
			const fullKey = `${locale}:${text}`;
			if (cache.has(fullKey)) {
				return 'done';
			}
			const failedAt = failedState.get(fullKey);
			if (failedAt !== undefined && Date.now() - failedAt < TRANSLATE_RETRY_COOLDOWN_MS) {
				return 'failed';
			}
			if (
				translating ||
				pendingRef.current.has(fullKey) ||
				inflightRef.current.has(fullKey)
			) {
				return 'pending';
			}
			return 'origin';
		},
		[locale, cache, translating, failedState],
	);

	return useMemo(
		() => ({
			locale,
			translating,
			setLocale,
			translateText,
			translateItems,
			getTranslationState,
		}),
		[locale, translating, setLocale, translateText, translateItems, getTranslationState],
	);
}
