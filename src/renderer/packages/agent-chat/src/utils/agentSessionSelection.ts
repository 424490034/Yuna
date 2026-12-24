import type { AgentSessionSnapshotAgent } from '../types/agentSessionTypes';

/** 是否为活跃（运行中/等待输入）子任务 */
export function isActiveAgent(agent: AgentSessionSnapshotAgent | null | undefined): boolean {
	return agent?.status === 'running' || agent?.status === 'waiting_input';
}

/** 选中 id 归一化：保持有效选中，否则回落最近更新的子任务 */
export function normalizeSelectedAgentId(
	current: string | null,
	agentsById: Record<string, AgentSessionSnapshotAgent>
): string | null {
	if (current && agentsById[current]) {
		return current;
	}
	const agents = Object.values(agentsById).sort((a, b) => b.updatedAt - a.updatedAt);
	return agents[0]?.id ?? null;
}

/**
 * 挑选面板应展示的子任务（自动跟随最新活跃项）：
 * - 当前选中项仍活跃 → 保留（不打断用户正在跟踪的运行中子任务）；
 * - 否则选中「最新活跃」的子任务（新出现的运行中/等待中子任务会自动被跟随）；
 * - 无活跃子任务 → 回落归一化（保持有效选中 / 最近更新）。
 */
export function pickSelectedAgentId(
	current: string | null,
	agentsById: Record<string, AgentSessionSnapshotAgent>
): string | null {
	if (current && isActiveAgent(agentsById[current])) {
		return current;
	}
	const actives = Object.values(agentsById)
		.filter((agent) => isActiveAgent(agent))
		.sort((a, b) => b.updatedAt - a.updatedAt);
	if (actives.length > 0) {
		return actives[0].id;
	}
	return normalizeSelectedAgentId(current, agentsById);
}
