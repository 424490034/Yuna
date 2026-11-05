/**
 * marketTranslate — 市场列表与详情翻译状态（缓存、批量请求、失败回落原文）。
 * 缓存键为 `${locale}:${text}`；失败同样写入原文，避免重复请求。
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useRequest } from '../../../../../hooks/useRequest';
import { NodeIPCServerUrl } from '../../../../../consts/request';

/** 翻译语种（origin=原文） */
export type MarketTranslateLocale = 'origin' | 'zh-CN' | 'en';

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
	// info 正在执行的刷新批次计数
	const activeFlushRef = useRef(0);
	// info 挂载状态，卸载后禁止 setState
	const mountedRef = useRef(true);
	// info 最新刷新函数（供微任务回调读取，避免循环依赖）
	const flushRef = useRef<() => void>(() => undefined);

	// info 翻译接口（手动触发）
	const [, fetchTranslate] = useRequest<TranslateResponse, TranslateRequest>(
		{ url: NodeIPCServerUrl.IdeTranslate, method: 'post' },
		{ manual: true },
	);

	// info 卸载时标记并清空待发送队列
	useEffect(
		() => () => {
			mountedRef.current = false;
			pendingRef.current.clear();
		},
		[],
	);

	/** 排入微任务执行刷新（同一轮渲染内多次 miss 只触发一次） */
	const scheduleFlush = useCallback(() => {
		if (flushScheduledRef.current) {
			return;
		}
		flushScheduledRef.current = true;
		void Promise.resolve().then(() => flushRef.current());
	}, []);

	/** 按语种分组批量请求译文，失败或缺失 key 一律回落原文 */
	const runFlush = useCallback(async () => {
		flushScheduledRef.current = false;
		// info 卸载后到达的回调直接丢弃
		if (!mountedRef.current) {
			pendingRef.current.clear();
			return;
		}
		const entries = Array.from(pendingRef.current.values());
		pendingRef.current.clear();
		if (entries.length === 0) {
			return;
		}
		for (const entry of entries) {
			inflightRef.current.add(entry.fullKey);
		}
		// info 本轮解析结果（批量结束后一次性合并进缓存）
		const resolved = new Map<string, string>();
		activeFlushRef.current += 1;
		if (mountedRef.current) {
			setTranslating(true);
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
					let translations: Record<string, string> = {};
					try {
						const response = await fetchTranslate({
							data: {
								texts: batch.map((entry) => ({ key: entry.key, text: entry.text })),
								targetLocale,
							},
						});
						translations = response.data?.translations ?? {};
					} catch {
						// info 网络或服务异常：按原文回落，写缓存避免重复请求
						translations = {};
					}
					for (const entry of batch) {
						const translated = translations[entry.key];
						resolved.set(
							entry.fullKey,
							typeof translated === 'string' && translated.trim() ? translated : entry.text,
						);
					}
				}
			}
		} finally {
			for (const entry of entries) {
				inflightRef.current.delete(entry.fullKey);
			}
			activeFlushRef.current -= 1;
			if (mountedRef.current) {
				if (activeFlushRef.current <= 0) {
					activeFlushRef.current = 0;
					setTranslating(false);
				}
				// info 合并译文触发重新渲染（引用变化使缓存查询重建）
				if (resolved.size > 0) {
					setCache((previous) => {
						const next = new Map(previous);
						for (const [key, value] of resolved) {
							next.set(key, value);
						}
						return next;
					});
				}
			}
		}
		// info 等待期间新增的条目继续补拉
		if (pendingRef.current.size > 0 && mountedRef.current) {
			scheduleFlush();
		}
	}, [fetchTranslate, scheduleFlush]);

	// info 持续同步最新刷新函数
	useEffect(() => {
		flushRef.current = () => {
			void runFlush();
		};
	}, [runFlush]);

	/** 切换语种（切回原文立即清除翻译中状态） */
	const setLocale = useCallback((next: MarketTranslateLocale) => {
		setLocaleState(next);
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

	return useMemo(
		() => ({ locale, translating, setLocale, translateText, translateItems }),
		[locale, translating, setLocale, translateText, translateItems],
	);
}
