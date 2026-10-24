/**
 * gatewayRoutingCore — 网关路由与参数透传纯函数
 *
 * service_tier 家族路由：按 api 协议判定家族（openai/anthropic/google），
 * 供请求层按家族决定是否携带 service_tier（各家族字段位置/取值不同）。
 * OpenRouter 路由：顶层 provider 字段（order/only 路由偏好）+ session_id 粘性路由。
 * store 检测：本地推理后端（转发上游未知）不发 store 字段。
 */

/** service tier 家族（字段位置/取值按家族区分） */
export type ServiceTierFamily = 'openai' | 'anthropic' | 'google';

/** OpenRouter 顶层 provider 路由偏好（路由顺序/白名单） */
export interface OpenRouterRouting {
	order?: string[];
	only?: string[];
}

/**
 * 判定 api 协议的 service tier 家族（无 tier 控制面返回 undefined）：
 * - openai 系（completions/responses）→ openai；
 * - anthropic-messages → anthropic；
 * - google-gemini → google。
 */
export function resolveServiceTierFamily(
	apiProtocol: string,
	_modelId: string
): ServiceTierFamily | undefined {
	if (apiProtocol === 'openai-completions' || apiProtocol === 'openai-responses') {
		return 'openai';
	}
	if (apiProtocol === 'anthropic-messages') {
		return 'anthropic';
	}
	if (apiProtocol === 'google-gemini') {
		return 'google';
	}
	return undefined;
}

/**
 * 注入 OpenRouter 网关路由参数（仅 OpenRouter host 生效）：
 * - 路由偏好存在 → 顶层 provider 字段（OpenRouter 专有 wire 语义）；
 * - 会话 id 存在 → session_id 粘性路由（上游观测分组）。
 * 非 OpenRouter host 原样返回不注入。
 */
export function applyGatewayRoutingParams(
	body: Record<string, unknown>,
	compat: { isOpenRouterHost: boolean; openRouterRouting?: OpenRouterRouting },
	sessionId?: string
): void {
	if (!compat.isOpenRouterHost) {
		return;
	}
	const routing = compat.openRouterRouting;
	if (routing && (routing.order?.length || routing.only?.length)) {
		const provider: Record<string, unknown> = {};
		if (routing.order?.length) {
			provider.order = routing.order;
		}
		if (routing.only?.length) {
			provider.only = routing.only;
		}
		body.provider = provider;
	}
	if (sessionId) {
		body.session_id = sessionId;
	}
}

/** 本地推理后端 host 特征（裸回环/常见本地推理端口/ollama 类路径） */
const LOCAL_BACKEND_HOST_PATTERN =
	/^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i;

/**
 * store 字段支持检测（URL 形态判定）：
 * - 本地推理后端（ollama/lmstudio/vllm 等裸回环端口）转发上游能力未知 → 不发 store；
 * - 官方/主流云网关 → 支持（保持既有行为）；
 * - 无法解析 → 保守支持（不破坏既有请求）。
 */
export function supportsStoreParam(baseUrl: string | undefined): boolean {
	if (!baseUrl) {
		return true;
	}
	try {
		const host = new URL(baseUrl).host;
		return !LOCAL_BACKEND_HOST_PATTERN.test(host);
	} catch {
		return true;
	}
}

/** OpenRouter host 判定（baseUrl host 命中 openrouter.ai） */
export function isOpenRouterBaseUrl(baseUrl: string | undefined): boolean {
	if (!baseUrl) {
		return false;
	}
	try {
		return new URL(baseUrl).host.toLowerCase().includes('openrouter');
	} catch {
		return false;
	}
}
