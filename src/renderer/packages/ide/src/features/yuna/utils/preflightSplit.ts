/**
 * 用户气泡正下方「过程区 (preflight) / assistant 气泡 (outcome)」的切分纯函数。
 *
 * 统一切分规则（流式与历史完全一致，任何 unit 都不会在两个区域之间迁移）：
 *   0) 显式信号 `outcome_marker`（由 LLM 调用 begin_outcome 工具产生）→ 在该位置切分，
 *      marker 自身归 outcome（不可见，渲染层会跳过）。这是最可靠的切分点：模型自己决定。
 *      只取首次出现，确保切分点单调前进。
 *   1) 否则 cutoff = 首个「非过程单元」（正文 markdown / 工具卡 / 命令 / 编辑结果 / 动态 UI…）。
 *      壳内只保留开头连续的过程单元（思考 / 活动 / 探索分组），其余全部进 outcome 气泡。
 *      这样壳永远只装过程：模型说出的话与执行结果始终在正文区可见，不会出现
 *      「正文先被塞进壳内限高滚动、回合结束再整体迁出」的位移与闪烁。
 *   2) 用户澄清兜底：把紧邻澄清上方的连续 markdown 一并外置，避免题面留在壳内。
 *
 * 关键不变量：
 *   - 返回的 preflight + outcome 拼接顺序与输入 units 完全一致；
 *   - 任意 unit 的归属只取决于它在序列中的位置与类型，与「回合是否进行中」无关，
 *     因此流式期间与落定后的渲染结果一致，不存在归属反转。
 */
import type { AssistantSegment } from '../utils/agentChatSegments';

type ThinkingSegment = Extract<AssistantSegment, { type: 'thinking' }>;
export type RenderUnit =
	| Exclude<AssistantSegment, { type: 'thinking' }>
	| { type: 'thinking_group'; chunks: ThinkingSegment[] };

/** 用户需在 UI 中作答的澄清类展示（否则会留在可收起的壳里，易被忽略）。 */
export function isUserFacingClarificationUnit(u: RenderUnit): boolean {
	if (u.type === 'activity') {
		return u.purpose === 'user_clarification';
	}
	if (u.type === 'activity_group') {
		return u.items.some((item) => item.purpose === 'user_clarification');
	}
	return false;
}

/**
 * outcome 的起点：首个澄清单元，并把紧邻其上方、与该澄清直接相关的连续 markdown 一并并入 outcome，
 * 避免「收尾说明文在 assistant 气泡、澄清却仍留在收起壳」的割裂。
 */
function userClarificationOutcomeStart(units: RenderUnit[]): number | null {
	let idx: number | null = null;
	for (let i = 0; i < units.length; i++) {
		if (isUserFacingClarificationUnit(units[i]!)) {
			idx = i;
			break;
		}
	}
	if (idx == null) {
		return null;
	}
	let start = idx;
	while (start > 0 && units[start - 1]!.type === 'markdown') {
		start--;
	}
	return start;
}

/** 真正的过程性 unit（思考 / 搜索 / 读取 / Explored 分组）—— 壳内唯一允许的内容 */
export function isProcessUnit(u: RenderUnit): boolean {
	return (
		u.type === 'thinking_group' || u.type === 'activity' || u.type === 'activity_group'
	);
}

/** 切分过程区与结果区 */
export function splitPreflightAndOutcome(units: RenderUnit[]): {
	preflight: RenderUnit[];
	outcome: RenderUnit[];
} {
	// 优先：LLM 显式调用 begin_outcome 产生的不可见 marker。首次出现即切分点。
	const markerIndex = units.findIndex((u) => u.type === 'outcome_marker');
	if (markerIndex >= 0) {
		return {
			preflight: units.slice(0, markerIndex),
			outcome: units.slice(markerIndex),
		};
	}

	// 壳内只保留开头连续的过程单元：首个非过程单元即结果区起点
	const firstOutcomeUnit = units.findIndex((u) => !isProcessUnit(u));
	let cutoff = firstOutcomeUnit < 0 ? units.length : firstOutcomeUnit;

	const clarifyStart = userClarificationOutcomeStart(units);
	if (clarifyStart != null) {
		cutoff = Math.min(cutoff, clarifyStart);
	}

	return { preflight: units.slice(0, cutoff), outcome: units.slice(cutoff) };
}

/** preflight 段是否有渲染价值（避免空壳） */
export function preflightHasContent(units: RenderUnit[]): boolean {
	for (const u of units) {
		if (u.type === 'thinking_group') {
			// info 只有带正文的思考才值得开壳，空思考（模型未产出 reasoning）不渲染空壳
			if (u.chunks.some((chunk) => chunk.text.trim().length > 0)) {
				return true;
			}
			continue;
		}
		if (u.type === 'activity' || u.type === 'activity_group') {
			return true;
		}
		if (u.type === 'markdown' && u.text.trim().length > 0) {
			return true;
		}
	}
	return false;
}
