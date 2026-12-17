/**
 * 用户气泡正下方「过程区 (preflight) / assistant 气泡 (outcome)」的切分纯函数。
 *
 * 切分规则（按优先级）：
 *   0) 显式信号 `outcome_marker`（由 LLM 调用 begin_outcome 工具产生）→ 在该位置切分，
 *      marker 自身归 outcome（不可见，渲染层会跳过）。这是最可靠的切分点：模型自己决定。
 *      只取首次出现，确保切分点单调前进。
 *   1) 无 marker 时，回合已结束（非 liveTurn）把末尾连续 markdown 视为模型最终正文切到 outcome；
 *      其前的内容（思考 / 活动 / 工具卡 / 文件编辑 / 差异 / 命令 / 流式代码 / 动态 UI 等）全部留在过程区壳内。
 *      回合仍在进行（liveTurn）且尚未收到 marker 时，末尾 markdown 也先留壳，
 *      待回合结束或 marker 到达再外置，避免流式期间内容在壳内外来回迁移。
 *   2) 用户澄清兜底：把紧邻澄清上方的连续 markdown 一并外置，避免题面留在壳内；
 *      即使存在 marker，位于 marker 之前的澄清也会被外置。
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

/** 末尾正文扫描时视为「透明」的单元：不可见或在正文区不产生可见内容，不应打断末尾连续 markdown */
function isTrailingTransparentUnit(u: RenderUnit): boolean {
	if (u.type === 'outcome_marker' || u.type === 'file_changes' || u.type === 'sub_agent_markdown') {
		return true;
	}
	// plan_todo 会被统一挪到段尾，需透传以找到它前面的收尾正文
	if (u.type === 'plan_todo') {
		return true;
	}
	// 空思考分组不构成可见内容
	if (u.type === 'thinking_group') {
		return !u.chunks.some((chunk) => chunk.text.trim().length > 0);
	}
	return false;
}

/** 切分过程区与结果区 */
export function splitPreflightAndOutcome(
	units: RenderUnit[],
	opts?: { liveTurn?: boolean }
): {
	preflight: RenderUnit[];
	outcome: RenderUnit[];
} {
	// 优先：LLM 显式调用 begin_outcome 产生的不可见 marker。首次出现即切分点。
	let cutoff = units.length;
	const markerIndex = units.findIndex((u) => u.type === 'outcome_marker');
	if (markerIndex >= 0) {
		cutoff = markerIndex;
	} else if (!opts?.liveTurn) {
		// 收尾正文外置：回合已结束时把末尾连续 markdown 作为模型最终正文，其前全部内容留壳；
		// 流式期间（未收到 marker）末尾正文仍先留壳，待落定或 marker 到达再外置
		let cursor = units.length;
		let foundMarkdown = false;
		while (cursor > 0) {
			const unit = units[cursor - 1]!;
			if (unit.type === 'markdown') {
				foundMarkdown = true;
				cursor--;
				continue;
			}
			if (isTrailingTransparentUnit(unit)) {
				cursor--;
				continue;
			}
			break;
		}
		if (foundMarkdown) {
			cutoff = cursor;
		}
	}

	// 用户澄清始终外置兜底：marker 之前若出现澄清，也一并外置，避免被壳体遮挡
	const clarifyStart = userClarificationOutcomeStart(units);
	if (clarifyStart != null) {
		cutoff = Math.min(cutoff, clarifyStart);
	}

	return { preflight: units.slice(0, cutoff), outcome: units.slice(cutoff) };
}

/** preflight 段是否有渲染价值（避免空壳） */
export function preflightHasContent(
	units: RenderUnit[],
	opts?: { skipPlanTodo?: boolean }
): boolean {
	for (const u of units) {
		// 不可见或壳内不渲染的单元：不单独撑起空壳
		if (
			u.type === 'outcome_marker' ||
			u.type === 'file_changes' ||
			u.type === 'sub_agent_markdown'
		) {
			continue;
		}
		if (u.type === 'thinking_group') {
			// info 只有带正文的思考才值得开壳，空思考（模型未产出 reasoning）不渲染空壳
			if (u.chunks.some((chunk) => chunk.text.trim().length > 0)) {
				return true;
			}
			continue;
		}
		if (u.type === 'markdown') {
			if (u.text.trim().length > 0) {
				return true;
			}
			continue;
		}
		// info 跳过 plan_todo 渲染时同样不视为有内容，避免壳展开后正文为空
		if (u.type === 'plan_todo' && opts?.skipPlanTodo) {
			continue;
		}
		// info 工具卡、文件编辑、差异、命令、流式代码、动态 UI 等均留在壳内渲染
		return true;
	}
	return false;
}
