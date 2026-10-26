/**
 * responsesEndpointCore — openai-responses 端点规范化与 opencode Go 网关会话头纯函数
 *
 * 背景（上游实测）：openai-responses 协议对裸域名 baseUrl（如 https://opencode.ai/zen/go）
 * 直接拼 /responses 会 404（真实端点为 /v1/responses）；opencode Go 网关强制要求
 * x-opencode-session 请求头（缺失返回 MissingSessionID 400）。此处集中纯函数供
 * modelFactory / nativeResponsesLanguageModel 消费，便于单测。
 */

/** 判定 baseUrl 是否已含版本段（/v1、/v1beta、/api/v3 等） */
function hasVersionSegment(trimmed: string): boolean {
	return /\/v\d+([a-z.]*)?(\/|$)/.test(trimmed);
}

/**
 * 规范化 openai-responses 请求 baseUrl：
 * - trim 尾部斜杠；
 * - codex OAuth 后端（登录流程写入的固定路径，无版本段）→ 原样保留，补 /v1 会 404；
 * - 已含版本段（/v1 等）或显式 /responses 路径 → 原样保留（用户自拼完整路径优先）；
 * - 其余（裸域名/无版本段路径）自动补 /v1，与 Anthropic 分支 resolveAnthropicBaseUrl 同策略；
 * - 空串原样返回（由调用方回退厂商默认端点后再处理）。
 */
export function resolveResponsesBaseUrl(
	baseUrl: string,
	options?: { oauthProvider?: string }
): string {
	const trimmed = (baseUrl ?? '').replace(/\/+$/, '');
	if (!trimmed) {
		return trimmed;
	}
	// info codex OAuth 后端地址为固定形态（/backend-api/codex，无版本段），补 /v1 会 404，原样保留
	if (options?.oauthProvider === 'codex') {
		return trimmed;
	}
	if (hasVersionSegment(trimmed)) {
		return trimmed;
	}
	if (/\/responses(\/|$)/.test(trimmed)) {
		return trimmed;
	}
	return `${trimmed}/v1`;
}

/**
 * 判定是否 opencode Go 网关（提供商标识或端点命中）：
 * - vendorId 含 opencode 关键字；
 * - 或 baseUrl host 含 opencode.ai。
 * 满足任一即视为 opencode Go 网关（该网关强制 x-opencode-session 头）。
 */
export function isOpencodeGatewayVendor(
	vendorId: string | undefined,
	baseUrl?: string
): boolean {
	const vendor = (vendorId ?? '').toLowerCase();
	if (vendor.includes('opencode')) {
		return true;
	}
	try {
		const host = baseUrl ? new URL(baseUrl).host.toLowerCase() : '';
		return host.includes('opencode.ai');
	} catch {
		return false;
	}
}

/**
 * 生成 opencode Go 网关会话头：
 * - threadId 提供时同一会话稳定复用同一会话 id（ses_ 前缀，网关路由效率要求）；
 * - threadId 缺省时使用模块级兜底 id（请求级会话，仍满足网关头存在性校验）；
 * - 非 opencode 网关返回空对象（调用方无需条件分支）。
 */
export function buildOpencodeSessionHeaders(
	threadId: string | undefined,
	isOpencodeGateway: boolean
): Record<string, string> {
	if (!isOpencodeGateway) {
		return {};
	}
	const normalized = (threadId ?? '').trim();
	const sessionKey = normalized || fallbackSessionId();
	// info 简单滚动缓存：同会话多次请求复用同一会话 id（map 有界防泄漏）
	let cached = sessionHeaderCache.get(sessionKey);
	if (!cached) {
		cached = `ses_${randomId()}`;
		sessionHeaderCache.set(sessionKey, cached);
		if (sessionHeaderCache.size > SESSION_CACHE_MAX) {
			const firstKey = sessionHeaderCache.keys().next().value;
			if (firstKey !== undefined) {
				sessionHeaderCache.delete(firstKey);
			}
		}
	}
	return { 'x-opencode-session': cached };
}

/** 会话头缓存上限（超出后淘汰最早条目，防长进程内存泄漏） */
const SESSION_CACHE_MAX = 256;

/** 模块级会话头缓存（threadId → ses_ id） */
const sessionHeaderCache = new Map<string, string>();

/** 兜底模块级随机会话 id（threadId 缺省场景） */
let fallbackSessionIdValue: string | undefined;

/** 读取或创建模块级兜底会话 id */
function fallbackSessionId(): string {
	if (!fallbackSessionIdValue) {
		fallbackSessionIdValue = `fallback-${randomId()}`;
	}
	return fallbackSessionIdValue;
}

/** 生成随机 id（hex 形态，无依赖实现） */
function randomId(): string {
	const bytes = new Uint8Array(16);
	globalThis.crypto.getRandomValues(bytes);
	return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}
