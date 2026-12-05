/**
 * chatErrorKind — 对话错误类别推导纯函数。
 *
 * 沿用错误分类核心的既有词汇与既有错误码，不另起同义词；
 * 仅在结构化状态已落入明确桶时才用文本细分，避免把未知错误误判为已知类别。
 */

import type { ChatErrorKind, ChatMessageErrorInfo } from '../types/threadTypes';

/** 错误气味色调：终态用 danger，可恢复用 warning，中止用 neutral */
export type ChatErrorTone = 'danger' | 'warning' | 'neutral';

/** 错误展示入参 */
export interface ChatErrorPresentationInput {
	/** 结构化错误信息（实时失败轮携带） */
	error?: ChatMessageErrorInfo;
	/** 气泡正文（用于结构化状态桶内的细分判定） */
	detail?: string;
	/** 当前时间（毫秒，测试可注入） */
	now?: number;
}

/** 上下文溢出特征（仅用于结构化状态已落在 400/413 桶时的细分） */
const CONTEXT_OVERFLOW_PATTERN =
	/(context_length_exceeded|model_context_window_exceeded|context_window_exceeded|prompt\s+(?:is\s+)?too\s+long|maximum\s+context\s+length|context\s+length|上下文.{0,8}(超|长)|超出.{0,8}(上下文|窗口))/i;

/** 载荷过大特征（413 / 超大附件、图片） */
const PAYLOAD_REJECTED_PATTERN =
	/(content too large|payload too large|request too large|request entity too large|image.{0,12}(size|dimension)|文件过大|图片.{0,8}(过大|超限))/i;

/** 并发上限特征 */
const CONCURRENCY_PATTERN = /(too many concurrent|concurrent(?: request)? limit|并发.{0,8}(上限|过多|超限)|同时请求过多)/i;

/** 容量/过载特征 */
const CAPACITY_PATTERN = /(overloaded|no.?capacity|capacity.?exceeded|high demand|容量.{0,8}(不足|紧张)|过载)/i;

/** 额度/配额特征 */
const QUOTA_PATTERN = /(quota|usage limit|credit balance|额度|配额|余额|用量上限|限额)/i;

/** 不需要建议重试的终态类别 */
const NON_RETRYABLE_KINDS: ReadonlySet<ChatErrorKind> = new Set<ChatErrorKind>([
	'quota_billing',
	'quota_window',
	'auth_failed',
	'policy_denied',
	'signed_content_rejected',
	'context_overflow',
	'payload_rejected',
	'content_blocked',
	'aborted',
	'tool_unresolved',
]);

/** 需要展示重置 / 等待提示的额度与限流类别 */
const RESET_HINT_KINDS: ReadonlySet<ChatErrorKind> = new Set<ChatErrorKind>([
	'quota_billing',
	'quota_window',
	'rate_limit',
	'concurrency_limit',
	'capacity_exhausted',
]);

/** warning 色调类别，其余非 neutral 类别统一用 danger */
const WARNING_KINDS: ReadonlySet<ChatErrorKind> = new Set<ChatErrorKind>([
	'quota_window',
	'rate_limit',
	'concurrency_limit',
	'capacity_exhausted',
	'server_error',
	'context_overflow',
	'transport_transient',
	'retries_exhausted',
	'malformed_function_call',
	'empty_response',
]);

/** 组合用于文本特征匹配的原文（结构化错误码 + 详情 + 气泡正文） */
function buildClassifyText(error: ChatMessageErrorInfo, detail?: string): string {
	return `${error.code ?? ''}\n${error.detail ?? ''}\n${detail ?? ''}`;
}

/** 对限流 / 额度错误做细分 */
function classifyLimitedKind(
	status: number | undefined,
	retryable: boolean | undefined,
	text: string,
): ChatErrorKind {
	// info 402 是计费墙，优先于并发 / 限流
	if (status === 402) {
		return 'quota_billing';
	}
	// info 不可重试的 429 属于用量窗口耗尽，而非瞬时频控
	if (retryable === false) {
		return CAPACITY_PATTERN.test(text) ? 'capacity_exhausted' : 'quota_window';
	}
	if (CONCURRENCY_PATTERN.test(text)) {
		return 'concurrency_limit';
	}
	if (QUOTA_PATTERN.test(text) && status === undefined) {
		return 'quota_window';
	}
	return 'rate_limit';
}

/** 对服务端错误做容量细分 */
function classifyServerKind(status: number | undefined, text: string): ChatErrorKind {
	// info 502/503/529 与过载文案属于容量类
	if (status === 502 || status === 503 || status === 529 || CAPACITY_PATTERN.test(text)) {
		return 'capacity_exhausted';
	}
	return 'server_error';
}

/** 对 4xx 参数类错误做溢出 / 载荷细分，无法确认时回落 unknown */
function classifyClientKind(status: number | undefined, text: string): ChatErrorKind {
	if (CONTEXT_OVERFLOW_PATTERN.test(text)) {
		return 'context_overflow';
	}
	if (status === 413 || PAYLOAD_REJECTED_PATTERN.test(text)) {
		return 'payload_rejected';
	}
	return 'unknown';
}

/** 按既有错误码推导类别 */
function classifyByCode(error: ChatMessageErrorInfo, text: string): ChatErrorKind | null {
	switch ((error.code ?? '').trim().toUpperCase()) {
		case 'AIRUNTIME_SIGNED_CONTENT_REJECTED':
			return 'signed_content_rejected';
		case 'AIRUNTIME_CONTENT_BLOCKED':
			return 'content_blocked';
		case 'AIRUNTIME_ACCOUNT_POLICY':
			return 'policy_denied';
		case 'AIRUNTIME_UNAUTHORIZED':
			return 'auth_failed';
		case 'AIRUNTIME_TOOL_CALL_FAILED':
			return 'tool_unresolved';
		case 'AIRUNTIME_MALFORMED_RESPONSE':
			return 'malformed_function_call';
		case 'AIRUNTIME_NETWORK_ERROR':
			return 'transport_transient';
		case 'AIRUNTIME_RATE_LIMITED':
			return classifyLimitedKind(error.statusCode, error.retryable, text);
		case 'AIRUNTIME_SERVER_ERROR':
			return classifyServerKind(error.statusCode, text);
		case 'AIRUNTIME_BAD_REQUEST':
			return classifyClientKind(error.statusCode, text);
		default:
			return null;
	}
}

/** 按 HTTP 状态码推导类别（无可用错误码时） */
function classifyByStatus(
	status: number,
	retryable: boolean | undefined,
	text: string,
): ChatErrorKind {
	if (status === 402) {
		return 'quota_billing';
	}
	if (status === 401 || status === 403) {
		return 'auth_failed';
	}
	if (status === 429) {
		return classifyLimitedKind(status, retryable, text);
	}
	if (status === 408 || status === 409 || status === 504) {
		return 'transport_transient';
	}
	if (status === 500) {
		return 'server_error';
	}
	if (status === 502 || status === 503 || status === 529) {
		return 'capacity_exhausted';
	}
	if (status === 400 || status === 413) {
		return classifyClientKind(status, text);
	}
	if (status >= 500 && status < 600) {
		return 'server_error';
	}
	return 'unknown';
}

/** 从既有结构化字段推导规范错误类别 */
export function resolveChatErrorKind(input: ChatErrorPresentationInput): ChatErrorKind {
	const error = input.error;
	if (!error) {
		return 'unknown';
	}
	// info 事件已携带规范类别时直接采用，渲染层不再按文本猜
	if (error.kind) {
		return error.kind;
	}
	const text = buildClassifyText(error, input.detail);
	const byCode = classifyByCode(error, text);
	if (byCode) {
		return byCode;
	}
	if (error.statusCode !== undefined) {
		return classifyByStatus(error.statusCode, error.retryable, text);
	}
	return 'unknown';
}

/** 判断类别是否建议重试 */
export function isKindRetryable(kind: ChatErrorKind): boolean {
	return !NON_RETRYABLE_KINDS.has(kind);
}

/** 按类别给出色调 */
export function toneForKind(kind: ChatErrorKind): ChatErrorTone {
	if (kind === 'aborted') {
		return 'neutral';
	}
	return WARNING_KINDS.has(kind) ? 'warning' : 'danger';
}

/** 判断类别是否需要重置 / 等待提示 */
export function isResetHintKind(kind: ChatErrorKind): boolean {
	return RESET_HINT_KINDS.has(kind);
}
