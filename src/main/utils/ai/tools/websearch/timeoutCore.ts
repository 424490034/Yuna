/**
 * timeoutCore — 联网检索硬超时的配置归一化（无 IO）
 *
 * 配置单位为秒，允许 1~300，缺省 60；非法值回退缺省值。
 */

/** 最小检索超时（秒） */
export const MIN_SEARCH_TIMEOUT_SECONDS = 1;

/** 最大检索超时（秒） */
export const MAX_SEARCH_TIMEOUT_SECONDS = 300;

/** 缺省检索超时（秒） */
export const DEFAULT_SEARCH_TIMEOUT_SECONDS = 60;

/** 归一检索超时（秒）：仅接受有限正数，夹取到 1~300 */
export function normalizeSearchTimeoutSeconds(value: unknown): number {
	const parsed =
		typeof value === 'number'
			? value
			: typeof value === 'string' && value.trim()
				? Number(value)
				: Number.NaN;
	if (!Number.isFinite(parsed) || parsed <= 0) {
		return DEFAULT_SEARCH_TIMEOUT_SECONDS;
	}
	return Math.min(MAX_SEARCH_TIMEOUT_SECONDS, Math.max(MIN_SEARCH_TIMEOUT_SECONDS, Math.ceil(parsed)));
}

/** 归一检索超时（毫秒） */
export function resolveSearchTimeoutMs(value: unknown): number {
	return normalizeSearchTimeoutSeconds(value) * 1_000;
}
