/**
 * responsesChainCore — Responses API previous_response_id 链式续接纯函数
 *
 * 端点支持服务端会话续接时（store:true 官方语义），历史 input 已存于服务端，
 * 仅需发增量 input + previous_response_id：省大量重复 token 与上传带宽。
 * 链失效（历史改写/端点不支持/响应过期）时自动断链全量重放，连续失效达上限
 * 永久禁用（防对不支持端点反复试错）。纯函数便于单测，状态由模型层持有。
 */

/** 连续 stale 失效上限（达到即永久禁用该模型的链式续接） */
export const OPENAI_RESPONSES_CHAIN_STALE_FAILURE_LIMIT = 3;

/** 链式续接会话状态（模型实例级持有） */
export interface ResponsesChainState {
	/** 永久禁用（连续失效达上限后置位） */
	disabled: boolean;
	/** 上一响应 id（链头；缺省无可续） */
	lastResponseId?: string;
	/** 上次请求的 input 条数（追加轮历史未改写判定基准） */
	lastInputCount?: number;
	/** 上次响应输出条数（增量起点参考，保留供调试与策略扩展） */
	lastResponseItemCount?: number;
	/** 连续 stale 失效计数（成功续链后清零） */
	staleFailures: number;
}

/** 创建链式续接会话状态 */
export function createResponsesChainState(): ResponsesChainState {
	return { disabled: false, staleFailures: 0 };
}

/**
 * 官方 OpenAI 端点判定（链式续接的默认门控基准）：
 * 官方 api.openai.com 与第一方 OAuth 后端（chatgpt.com）可靠支持
 * previous_response_id；第三方 /v1/responses 代理常忽略或拒绝该参数——
 * 拒绝型有 stale 自愈兜底，**忽略型静默丢上下文**（每轮只发增量导致模型失忆），
 * 故第三方端点默认关闭链式，仅显式覆盖（providerOptions）可开启。
 */
export function isOfficialOpenAIResponsesEndpoint(baseUrl: string | undefined): boolean {
	if (!baseUrl) {
		return false;
	}
	try {
		const host = new URL(baseUrl).host.toLowerCase();
		return (
			host === 'api.openai.com' ||
			host === 'chatgpt.com' ||
			host.endsWith('.chatgpt.com')
		);
	} catch {
		return false;
	}
}

/**
 * 链式续接启用判定：
 * - 显式覆盖优先（true 强制开 / false 强制关）；
 * - 无覆盖时按端点基准：官方端点默认开，第三方默认关。
 */
export function resolveChainEnabled(
	baseUrl: string | undefined,
	explicitOverride?: boolean
): boolean {
	return explicitOverride ?? isOfficialOpenAIResponsesEndpoint(baseUrl);
}

/**
 * 识别链失效类错误：
 * - 错误码 previous_response_not_found；
 * - 消息含 previous response 且带 not found/invalid/expired/stale/unsupported 语义
 *   （后者覆盖端点整体拒绝该参数的场景）。
 */
export function isStalePreviousResponseError(error: unknown): boolean {
	if (!error || typeof error !== 'object') {
		return false;
	}
	const code = (error as { code?: unknown }).code;
	if (code === 'previous_response_not_found') {
		return true;
	}
	const message = error instanceof Error ? error.message : String(error ?? '');
	return (
		/previous[ _]?response/i.test(message) &&
		/not[ _]?found|invalid|expired|stale|unsupported/i.test(message)
	);
}

/**
 * 链可续判定：未禁用 + 有上一响应 id + 本轮 input 数不少于上次
 * （追加轮历史只增不变；变少说明历史被改写/裁剪，须全量重放）。
 */
export function shouldResumeChain(
	chain: ResponsesChainState,
	currentInputCount: number
): boolean {
	if (chain.disabled || !chain.lastResponseId) {
		return false;
	}
	return (
		typeof chain.lastInputCount === 'number' &&
		currentInputCount >= chain.lastInputCount
	);
}

/**
 * 构造本轮请求 input 与链头：
 * - 可续 → 截去已上报前缀仅发增量，携带 previousResponseId；
 * - 不可续 → 全量重放，previousResponseId 置空（调用方不发该字段）。
 */
export function buildChainedResponsesInput<T>(
	fullInput: T[],
	chain: ResponsesChainState
): { input: T[]; previousResponseId?: string } {
	if (!shouldResumeChain(chain, fullInput.length)) {
		return { input: fullInput };
	}
	const lastCount = chain.lastInputCount ?? 0;
	const delta = fullInput.slice(lastCount);
	if (delta.length === 0) {
		// info 无增量（同参重试）：全量重放最稳（服务端态可能与本地不同步）
		return { input: fullInput };
	}
	return { input: delta, previousResponseId: chain.lastResponseId };
}

/** 记录一次链失效；连续达上限置永久禁用 */
export function registerChainStaleFailure(chain: ResponsesChainState): void {
	chain.staleFailures += 1;
	if (chain.staleFailures >= OPENAI_RESPONSES_CHAIN_STALE_FAILURE_LIMIT) {
		chain.disabled = true;
	}
}

/** 链续接成功后更新会话状态（失效计数清零） */
export function updateChainAfterSuccess(
	chain: ResponsesChainState,
	responseId: string,
	inputCount: number,
	responseItemCount: number
): void {
	chain.lastResponseId = responseId;
	chain.lastInputCount = inputCount;
	chain.lastResponseItemCount = responseItemCount;
	chain.staleFailures = 0;
}
