/**
 * 平台提供商模型列表拉取：按当前表单 URL / API Key / 协议调用现有模型发现动作，
 * 支持已保存密钥回退、来源缓存、强制刷新与竞态丢弃。
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { axiosInstance } from '../vendor/renderer/packages/ide/src/config/setupAxios';
import {
	buildOpenClawDiscoverProvider,
	buildOpenClawModelSourceKey,
	parseOpenClawModelDiscoveryResult,
	type OpenClawModelCandidate,
} from '../utils/openClawModelPickerCore';

/** 模型发现所需的 shell 调用面 */
export type OpenClawModelDiscoveryShell = {
	invoke: (channel: string, ...args: unknown[]) => Promise<unknown>;
};

/** 模型拉取失败原因 */
export type OpenClawModelDiscoveryErrorKind =
	| 'missing-url'
	| 'missing-key'
	| 'saved-key-unavailable'
	| 'unavailable'
	| 'request';

/** 模型拉取失败信息 */
export interface OpenClawModelDiscoveryError {
	/** 失败分类（由展示层映射为文案） */
	kind: OpenClawModelDiscoveryErrorKind;
	/** 后端错误详情（仅 request 分类） */
	detail?: string;
}

/** hook 入参 */
export interface UseOpenClawModelDiscoveryParams {
	/** 渲染壳（空时无法发起发现） */
	shell: OpenClawModelDiscoveryShell | null;
	/** 编辑态账户 id（密钥留空时用于回退已保存密钥） */
	editingAccountId?: string;
	/** 表单当前 Base URL */
	baseUrl: string;
	/** 表单当前输入的 API Key */
	apiKey: string;
	/** 表单当前请求协议 */
	apiProtocol: string;
	/** 是否必须有 Base URL（预设未提供地址输入时可留空，由协议默认端点兜底） */
	requireBaseUrl?: boolean;
	/** API Key 是否必填（缺省必须；本地/OAuth 类提供商可不需要密钥） */
	requiresApiKey?: boolean;
	/** 读取已保存密钥（缺省走平台详情接口） */
	loadSavedApiKey?: (accountId: string) => Promise<string>;
}

/** hook 返回值 */
export interface UseOpenClawModelDiscoveryResult {
	/** 拉取到的候选模型 */
	models: OpenClawModelCandidate[];
	/** 是否正在拉取 */
	loading: boolean;
	/** 最近一次失败信息 */
	error: OpenClawModelDiscoveryError | null;
	/** 当前表单来源是否已偏离已加载列表 */
	stale: boolean;
	/** 是否已有成功拉取结果（含空列表） */
	loaded: boolean;
	/** 后端提示（缓存回退等） */
	notice: string | null;
	/** 打开下拉或刷新时拉取；同一来源已加载时仅在 force 下重拉 */
	load: (options?: { force?: boolean }) => Promise<void>;
}

/**
 * 读取平台账户已保存的 API Key（无密钥或失败返回空串）
 */
export async function loadSavedOpenClawProviderApiKey(accountId: string): Promise<string> {
	try {
		const response = await axiosInstance.post('/openclaw/providers/detail', {
			providerId: accountId,
			action: 'getApiKey',
		});
		const body = (response?.data ?? {}) as { apiKey?: unknown };
		return typeof body.apiKey === 'string' ? body.apiKey.trim() : '';
	} catch {
		return '';
	}
}

/**
 * 平台提供商模型列表拉取 hook
 */
export function useOpenClawModelDiscovery(
	params: UseOpenClawModelDiscoveryParams,
): UseOpenClawModelDiscoveryResult {
	const {
		shell,
		editingAccountId,
		baseUrl,
		apiKey,
		apiProtocol,
		requireBaseUrl,
		requiresApiKey = true,
		loadSavedApiKey,
	} = params;
	const [models, setModels] = useState<OpenClawModelCandidate[]>([]);
	const [loading, setLoading] = useState(false);
	const [error, setError] = useState<OpenClawModelDiscoveryError | null>(null);
	const [notice, setNotice] = useState<string | null>(null);
	const [loadedInputKey, setLoadedInputKey] = useState<string | null>(null);
	/** 最近一次成功加载对应的表单来源键 */
	const loadedInputKeyRef = useRef<string | null>(null);
	/** 进行中请求对应的表单来源键 */
	const loadingInputKeyRef = useRef<string | null>(null);
	/** 请求序号（用于丢弃过期响应与卸载后更新） */
	const requestIdRef = useRef(0);
	/** 编辑账户已保存密钥缓存（会话内复用，不写回表单） */
	const savedKeyCacheRef = useRef<Map<string, string>>(new Map());

	/** 当前表单来源键 */
	const inputKey = useMemo(
		() => buildOpenClawModelSourceKey({ baseUrl, apiKey, apiProtocol }),
		[baseUrl, apiKey, apiProtocol],
	);

	// info 卸载时递增请求序号，阻止迟到响应继续写入状态
	useEffect(() => {
		return () => {
			requestIdRef.current += 1;
		};
	}, []);

	/** 拉取模型列表（load 只在打开/刷新时由交互触发，不做自动 effect） */
	const load = useCallback(
		async (options?: { force?: boolean }): Promise<void> => {
			const trimmedBaseUrl = baseUrl.trim();
			if (requireBaseUrl !== false && !trimmedBaseUrl) {
				requestIdRef.current += 1;
				loadingInputKeyRef.current = null;
				setLoading(false);
				setError({ kind: 'missing-url' });
				return;
			}
			if (!shell) {
				requestIdRef.current += 1;
				loadingInputKeyRef.current = null;
				setLoading(false);
				setError({ kind: 'unavailable' });
				return;
			}
			// info 同一来源请求进行中或已成功加载且未强制刷新时不重复发请求
			if (loadingInputKeyRef.current === inputKey) {
				return;
			}
			if (!options?.force && loadedInputKeyRef.current === inputKey) {
				return;
			}

			requestIdRef.current += 1;
			const requestId = requestIdRef.current;
			loadingInputKeyRef.current = inputKey;
			setLoading(true);
			setError(null);
			setNotice(null);
			try {
				let effectiveApiKey = apiKey.trim();
				if (!effectiveApiKey) {
					const accountId = editingAccountId?.trim() ?? '';
					let savedApiKey = accountId ? savedKeyCacheRef.current.get(accountId) ?? '' : '';
					if (!savedApiKey && accountId) {
						const saved = loadSavedApiKey
							? await loadSavedApiKey(accountId)
							: await loadSavedOpenClawProviderApiKey(accountId);
						// info 读取保存密钥期间来源已变化：丢弃本次结果
						if (requestId !== requestIdRef.current) {
							return;
						}
						savedApiKey = saved.trim();
						if (savedApiKey) {
							savedKeyCacheRef.current.set(accountId, savedApiKey);
						}
					}
					if (savedApiKey) {
						effectiveApiKey = savedApiKey;
					} else if (!requiresApiKey) {
						effectiveApiKey = '';
					} else {
						setError({ kind: accountId ? 'saved-key-unavailable' : 'missing-key' });
						return;
					}
				}
				const provider = buildOpenClawDiscoverProvider({
					accountId: editingAccountId,
					baseUrl: trimmedBaseUrl,
					apiKey: effectiveApiKey,
					apiProtocol,
				});
				const raw = await shell.invoke('settings:discoverProviderModels', provider);
				// info 过期请求直接丢弃，不覆盖新来源结果
				if (requestId !== requestIdRef.current) {
					return;
				}
				const parsed = parseOpenClawModelDiscoveryResult(raw);
				if (!parsed.ok) {
					setError({ kind: 'request', detail: parsed.error });
					return;
				}
				setModels(parsed.models);
				setNotice(parsed.message ?? null);
				loadedInputKeyRef.current = inputKey;
				setLoadedInputKey(inputKey);
			} catch (err) {
				if (requestId !== requestIdRef.current) {
					return;
				}
				setError({
					kind: 'request',
					detail: err instanceof Error ? err.message : String(err),
				});
			} finally {
				if (requestId === requestIdRef.current) {
					setLoading(false);
					loadingInputKeyRef.current = null;
				}
			}
		},
		[apiKey, apiProtocol, baseUrl, editingAccountId, inputKey, loadSavedApiKey, requireBaseUrl, requiresApiKey, shell],
	);

	// info 来源已变化时保留原列表与已选模型，仅标记需重新拉取
	const stale = loadedInputKey !== null && loadedInputKey !== inputKey;

	return {
		models,
		loading,
		error,
		stale,
		loaded: loadedInputKey !== null,
		notice,
		load,
	};
}
