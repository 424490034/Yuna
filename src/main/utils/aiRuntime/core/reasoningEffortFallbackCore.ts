/**
 * reasoningEffortFallbackCore — 推理力度降级重试纯函数
 *
 * 上游对 reasoning_effort 的三类拒绝（值不支持/参数整体不识别/chat_template_kwargs 拼写白名单）
 * 均为请求级 400：按档位秩降级重试一次即可自愈，且会话内记住降级档避免重复踩坑。
 * 请求体构造/错误识别集中此处纯函数，供 native 模型层（responses/completions 共用）消费。
 */

/** 推理力度档位（IDE 思考档位词表同键空间，none 为显式关闭） */
export type ReasoningEffortValue =
	| 'none'
	| 'minimal'
	| 'low'
	| 'medium'
	| 'high'
	| 'max';

/** 档位秩（降级顺序；数值越小档位越低） */
export const EFFORT_RANK: Record<ReasoningEffortValue, number> = {
	none: 0,
	minimal: 1,
	low: 2,
	medium: 3,
	high: 4,
	max: 5,
};

/** 合法档位白名单（错误识别时判定"值"语义的辅助） */
const KNOWN_EFFORT_VALUES: readonly string[] = [
	'none',
	'minimal',
	'low',
	'medium',
	'high',
	'xhigh',
	'max',
];

/** chat_template_kwargs 拼写剥离哨兵：上游仅拒绝该拼写而非力度值本身 */
export const StripTemplateKwargReasoningEffort = Symbol(
	'strip-template-kwarg-reasoning-effort'
);

/** 降级动作：新档位值，或模板 kwarg 拼写剥离哨兵 */
export type ReasoningEffortFallback =
	| string
	| null
	| typeof StripTemplateKwargReasoningEffort;

/** 会话级降级记忆（key=模型标识，value=降级档/剥离哨兵） */
export interface ReasoningEffortFallbackState {
	fallbacks: Map<string, ReasoningEffortFallback>;
}

/** 创建会话级降级记忆 */
export function createReasoningEffortFallbackState(): ReasoningEffortFallbackState {
	return { fallbacks: new Map() };
}

/** 查询模型已记录的降级档 */
export function getReasoningEffortFallback(
	state: ReasoningEffortFallbackState | undefined,
	modelKey: string
): ReasoningEffortFallback | undefined {
	return state?.fallbacks.get(modelKey);
}

/** 记录模型降级档（下次请求直接使用，不再踩 400） */
export function rememberReasoningEffortFallback(
	state: ReasoningEffortFallbackState | undefined,
	modelKey: string,
	fallback: ReasoningEffortFallback
): void {
	if (!state) {
		return;
	}
	state.fallbacks.set(modelKey, fallback);
}

/**
 * 识别"上游拒绝推理力度"类错误（请求级 400 三类）：
 * - 值不支持：Unsupported value: reasoning_effort / reasoning.effort not supported；
 * - 参数整体不识别：Unsupported parameter: reasoning；
 * - chat_template_kwargs.reasoning_effort 拼写被白名单拒绝。
 * 温度/限流等无关错误不命中。
 */
export function isReasoningEffortUnsupportedError(errorText: unknown): boolean {
	if (typeof errorText !== 'string' || !errorText) {
		return false;
	}
	const text = errorText.toLowerCase();
	// info 必须带 reasoning 语义，排除温度等其他参数拒绝
	const mentionsReasoning = text.includes('reasoning');
	if (!mentionsReasoning) {
		return false;
	}
	const rejectsValue =
		(text.includes('unsupported value') || text.includes('unsupported parameter')) &&
		(text.includes('reasoning_effort') || text.includes('reasoning.effort') || /\breasoning\b/.test(text));
	const rejectsTemplateKwarg =
		text.includes('chat_template_kwargs') && text.includes('reasoning_effort');
	const effortValueUnknown =
		text.includes('reasoning') &&
		text.includes('effort') &&
		KNOWN_EFFORT_VALUES.some((value) => text.includes(`"${value}"`)) &&
		(text.includes('not permitted') || text.includes('not supported') || text.includes('invalid'));
	return rejectsValue || rejectsTemplateKwarg || effortValueUnknown;
}

/** 降级决策（请求体 + 拒绝文案 → 应执行的降级动作） */
export interface ReasoningEffortFallbackDecision {
	/** 降级动作（新档位值或拼写剥离哨兵） */
	fallback: Exclude<ReasoningEffortFallback, null>;
	/** 是否属于 chat_template_kwargs 拼写被拒 */
	templateKwargRejected: boolean;
	/** 当前生效的力度值（空串表示未携带） */
	currentEffort: string;
}

/**
 * 解析降级决策（fetch 与 WebSocket 两条传输共用）：
 * - 错误文案命中 chat_template_kwargs → 剥离拼写；
 * - 否则按当前档位秩下降一级；
 * - 已是最低档返回 null（无可降级，停止重试）。
 */
export function resolveReasoningEffortFallbackDecision(
	body: Record<string, unknown>,
	errorText: string,
): ReasoningEffortFallbackDecision | null {
	if (!isReasoningEffortUnsupportedError(errorText)) {
		return null;
	}
	const templateKwargRejected = errorText.toLowerCase().includes('chat_template_kwargs');
	const currentEffort =
		(body.reasoning as { effort?: string } | undefined)?.effort ??
		(body.chat_template_kwargs as { reasoning_effort?: string } | undefined)?.reasoning_effort ??
		'';
	const fallback = templateKwargRejected
		? StripTemplateKwargReasoningEffort
		: demoteReasoningEffort(currentEffort);
	if (fallback === null) {
		return null;
	}
	return { fallback, templateKwargRejected, currentEffort };
}

/** 查档位秩（未知值回退 medium 秩，保证降级链可用） */
function rankOf(effort: string): number {
	const known = effort as ReasoningEffortValue;
	return known in EFFORT_RANK ? EFFORT_RANK[known] : EFFORT_RANK.medium;
}

/**
 * 档位降级：按秩下降一级；
 * - 已是最低档（minimal/none）→ null（无可降级，停止重试）；
 * - 未知档位 → 回退 medium（保守起点）。
 */
export function demoteReasoningEffort(effort: string): string | null {
	const rank = rankOf(effort);
	const below = (Object.entries(EFFORT_RANK) as Array<[ReasoningEffortValue, number]>)
		.filter(([, r]) => r < rank)
		.sort((a, b) => b[1] - a[1]);
	const target = below[0]?.[0];
	return target ?? null;
}

/**
 * 构造降级重试请求体（纯函数，不改写原 body）：
 * - fallback 为档位字符串 → reasoning.effort 换为该档（无 reasoning 字段时补建）；
 * - fallback 为剥离哨兵 → 移除 chat_template_kwargs，力度值提升到顶层 reasoning_effort。
 */
export function buildReasoningEffortRetryBody(
	body: Record<string, unknown>,
	fallback: Exclude<ReasoningEffortFallback, null>
): Record<string, unknown> {
	const next = { ...body };
	// info 拼写剥离哨兵：拒绝点在 kwarg 拼写而非力度值，剥离后值提升到顶层字段
	if (fallback === StripTemplateKwargReasoningEffort) {
		delete next.chat_template_kwargs;
		delete next.reasoning;
		const kwarg = (body as Record<string, unknown>).chat_template_kwargs as
			| { reasoning_effort?: unknown }
			| undefined;
		const kwargValue =
			kwarg && typeof kwarg === 'object' ? kwarg.reasoning_effort : undefined;
		if (kwargValue !== undefined) {
			next.reasoning_effort = kwargValue;
		}
		return next;
	}
	next.reasoning = { ...(next.reasoning as object | undefined), effort: fallback };
	return next;
}
