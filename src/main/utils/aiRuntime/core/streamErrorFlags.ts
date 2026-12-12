/**
 * streamErrorFlags — 上游错误文本结构化分类标志（纯函数）
 *
 * 把文本匹配判定收敛为一组布尔标志（usageLimit/authError/rateLimited/validation/
 * accountPolicy/contentBlocked/tls/malformedFunctionCall/providerFinishError/
 * emptyResponse/staleResponsesItem），供错误事件推送、回退链判定、凭据轮转豁免、
 * 界面分类图标消费；与 streamErrorHandler 的中文分类互补：
 * 分类回答"用户看到什么"，flags 回答"系统如何处置"。
 *
 * 单一事实源：全部维度判定在此收口，streamErrorHandler 分类分支与本文件的
 * buildStreamErrorFlags 共用同一组谓词，避免多处正则漂移。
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
	/** 账户/组织政策拒绝（凭据有效但不允许该操作，轮转兄弟凭据无意义） */
	accountPolicy?: boolean;
	/** 内容安全拦截（provider 安全策略拒绝，终态不重试） */
	contentBlocked?: boolean;
	/** TLS 证书验证失败（确定性传输失败，重试无益） */
	tls?: boolean;
	/** 模型输出畸形工具调用（重放可自愈） */
	malformedFunctionCall?: boolean;
	/** provider 返回 error finish_reason（瞬态可重试） */
	providerFinishError?: boolean;
	/** 空输出（thought-only 等无最终正文形态） */
	emptyResponse?: boolean;
	/** Responses 过期 item 引用（previous response 已失效，重放需刷新引用） */
	staleResponsesItem?: boolean;
	/** Anthropic 400 签名内容拒绝（同请求/同模型必然复现，禁止重试与回退） */
	signedContentRejection?: boolean;
	/** 传输层重试已耗尽（禁止同模型重放，允许回退链） */
	transportRetriesExhausted?: boolean;
	/** 推理抽取拒答（category=reasoning_extraction，走有界三段式恢复） */
	reasoningExtraction?: boolean;
}

/** 判定文本含任一关键词（大小写不敏感） */
function hasAny(text: string, keywords: readonly string[]): boolean {
	return keywords.some((keyword) => text.includes(keyword));
}

/** 账户/组织政策拒绝形态：凭据有效但 org/plan/model 策略不允许（permission_error 家族文案） */
const ACCOUNT_POLICY_PATTERN =
	/oauth_not_allowed_for_organization|permission_error|not allowed for this organization|org(?:anization)? (?:policy|restriction)|plan (?:does not|doesn't) (?:include|support)|account (?:policy|restriction)/i;

/** 内容安全拦截形态：provider 安全/moderation 策略拒绝 */
const CONTENT_BLOCKED_PATTERN =
	/content_filter|content policy|content blocked|moderation|safety system|safety filter/i;

/** TLS 证书验证失败形态：确定性证书类传输失败 */
export const TLS_FAILURE_PATTERN =
	/net::ERR_CERT_[A-Z0-9_]+|unable to verify(?: the)? (?:first )?certificate|self[- ]signed certificate|certificate verif(?:y|ication)|SSL routines.*certificate/i;

/** 模型输出畸形工具调用形态：重放可自愈（确定性 llama.cpp 类 500 由调用方剥离） */
const MALFORMED_FUNCTION_CALL_PATTERN =
	/malformed[_. ]?(?:function[_. ]?call|tool[_. ]?call|response)|unexpected[_. ]?tool[_. ]?call/i;

/** provider 返回 error finish_reason 形态 */
const PROVIDER_FINISH_ERROR_PATTERN =
	/Provider (?:returned error finish_reason|finish_reason:\s*error)/i;

/** 空输出形态（thought-only 无最终正文） */
const EMPTY_RESPONSE_PATTERN = /\bthought-only response without final output\b/i;

/** Responses 过期 item 引用形态（item 失效的高信号形态：明确的 item not found 或 previous_response 参数语境） */
const STALE_RESPONSE_ITEM_PATTERN =
	/Item with id ['"][^'"]+['"] not found|previous[ _]response/i;

/** 网关 flaky 400 登记表：有效载荷被网关间歇性拒绝、字节级重放可成功（实战例外登记，仅收窄形态防误吞真校验 400） */
const GATEWAY_FLAKY_400_PATTERN =
	/provided url does not appear to be valid|download multimodal file timed out|floating[ _-]?point nan\b.*\bdetected in generation/i;

/** 判定文本是否为账户政策拒绝（供凭据轮转豁免判定复用） */
export function isAccountPolicyText(text: string | undefined): boolean {
	return typeof text === 'string' && text.length > 0 && ACCOUNT_POLICY_PATTERN.test(text);
}

/** 判定文本是否为 TLS 证书验证失败（供网络分类与传输重试判定复用） */
export function isTlsFailureText(text: string | undefined): boolean {
	return typeof text === 'string' && text.length > 0 && TLS_FAILURE_PATTERN.test(text);
}

/** 判定文本是否为内容安全拦截（供错误分类复用；调用方须以状态码门控防误吞 5xx） */
export function isContentBlockedText(text: string | undefined): boolean {
	return typeof text === 'string' && text.length > 0 && CONTENT_BLOCKED_PATTERN.test(text);
}

/** 判定文本是否命中网关 flaky 400 登记表（供 4xx 终态豁免复用） */
export function isGatewayFlaky400Text(text: string | undefined): boolean {
	return typeof text === 'string' && text.length > 0 && GATEWAY_FLAKY_400_PATTERN.test(text);
}

/**
 * 从错误文本提取结构化标志（多标志可叠加，如 429+quota）：
 * - usageLimit：quota/usage limit/credit/billing 类；
 * - authError：401/403/invalid api key/unauthorized；
 * - rateLimited：429/rate limit/too many requests；
 * - validation：invalid request/unsupported parameter/unsupported value/invalid schema；
 * - accountPolicy/contentBlocked/tls/malformedFunctionCall/providerFinishError/
 *   emptyResponse/staleResponsesItem：细分维度（语义见接口注释）。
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
	if (isAccountPolicyText(errorText)) {
		flags.accountPolicy = true;
	}
	if (CONTENT_BLOCKED_PATTERN.test(text)) {
		flags.contentBlocked = true;
	}
	if (isTlsFailureText(errorText)) {
		flags.tls = true;
	}
	if (MALFORMED_FUNCTION_CALL_PATTERN.test(text)) {
		flags.malformedFunctionCall = true;
	}
	if (PROVIDER_FINISH_ERROR_PATTERN.test(errorText)) {
		flags.providerFinishError = true;
	}
	if (EMPTY_RESPONSE_PATTERN.test(text)) {
		flags.emptyResponse = true;
	}
	if (STALE_RESPONSE_ITEM_PATTERN.test(text)) {
		flags.staleResponsesItem = true;
	}
	// info 传输耗尽 token 由 nativeLanguageModel 写入 detail，跨错误边界仍可识别
	if (text.includes('transport_retry_exhausted')) {
		flags.transportRetriesExhausted = true;
	}
	// info 签名内容拒绝要求显式 400，避免 429 等状态误吞
	if (
		/\b400\b/.test(text) &&
		(text.includes('compaction_content_mismatch') ||
			/immutable[^\n]{0,40}thinking/.test(text) ||
			/latest[^\n]{0,40}(?:message|thinking)[^\n]{0,40}cannot be modified/.test(text))
	) {
		flags.signedContentRejection = true;
	}
	return flags;
}
