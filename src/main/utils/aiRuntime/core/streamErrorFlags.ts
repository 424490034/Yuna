/**
 * streamErrorFlags — 上游错误文本结构化分类标志（纯函数）
 *
 * 把文本匹配判定收敛为一组布尔标志（usageLimit/authError/rateLimited/validation），
 * 供错误事件推送、回退链判定、界面分类图标消费；与 streamErrorHandler 的中文
 * 分类互补：分类回答"用户看到什么"，flags 回答"系统如何处置"。
 */

/** 结构化错误标志（按需出现，无命中为空对象） */
export interface StreamErrorFlags {
	/** 用量/配额上限（计费墙，切模型或充值可解） */
	usageLimit?: boolean;
	/** 认证失败（Key 无效/过期/无权限） */
	authError?: boolean;
	/** 限流（429/速率/容量，可退避重试） */
	rateLimited?: boolean;
	/** 参数校验拒绝（4xx 请求结构问题，重试无意义） */
	validation?: boolean;
}

/** 判定文本含任一关键词（大小写不敏感） */
function hasAny(text: string, keywords: readonly string[]): boolean {
	return keywords.some((keyword) => text.includes(keyword));
}

/**
 * 从错误文本提取结构化标志（多标志可叠加，如 429+quota）：
 * - usageLimit：quota/usage limit/credit/billing 类；
 * - authError：401/403/invalid api key/unauthorized；
 * - rateLimited：429/rate limit/too many requests；
 * - validation：invalid request/unsupported parameter/unsupported value/invalid schema。
 */
export function buildStreamErrorFlags(errorText: unknown): StreamErrorFlags {
	if (typeof errorText !== 'string' || !errorText) {
		return {};
	}
	const text = errorText.toLowerCase();
	const flags: StreamErrorFlags = {};
	if (
		hasAny(text, [
			'quota',
			'usage limit',
			'billing',
			'insufficient_credit',
			'exceeded your current',
		])
	) {
		flags.usageLimit = true;
	}
	if (
		text.includes('401') ||
		text.includes('403') ||
		text.includes('unauthorized') ||
		hasAny(text, ['invalid api key', 'invalid_api_key', 'incorrect api key', 'forbidden'])
	) {
		flags.authError = true;
	}
	if (
		text.includes('429') ||
		text.includes('rate limit') ||
		text.includes('too many requests')
	) {
		flags.rateLimited = true;
	}
	if (
		hasAny(text, [
			'invalid request',
			'unsupported parameter',
			'unsupported value',
			'invalid schema',
			'extra inputs are not permitted',
			'invalid_request_error',
		])
	) {
		flags.validation = true;
	}
	return flags;
}
