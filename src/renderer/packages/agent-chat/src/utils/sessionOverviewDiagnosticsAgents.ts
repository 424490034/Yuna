/** 会话诊断的子智能体树与状态汇总（纯函数）。 */
import type { AgentSessionSnapshotAgent } from '../types/agentSessionTypes';

/** 子智能体树行 */
export interface SessionOverviewAgentRow {
	/** 稳定 key */
	readonly key: string;
	/** 智能体快照 */
	readonly agent: AgentSessionSnapshotAgent;
	/** 树深度（根为 0） */
	readonly depth: number;
	/** 耗时（毫秒） */
	readonly durationMs: number | null;
	/** 总 token（未采集为 null） */
	readonly totalTokens: number | null;
}

/** 子智能体状态汇总 */
export interface SessionOverviewAgentSummary {
	/** 全部数量（含嵌套） */
	readonly total: number;
	/** 运行中 */
	readonly running: number;
	/** 等待输入 */
	readonly waitingInput: number;
	/** 已完成 */
	readonly completed: number;
	/** 失败 */
	readonly failed: number;
}

/** 读取有限数值 */
function isFiniteNumber(value: number | null | undefined): value is number {
	return typeof value === 'number' && Number.isFinite(value);
}

/** 构建子智能体树并按层级展平 */
export function buildAgentRows(
	agentsById: Readonly<Record<string, AgentSessionSnapshotAgent>> | null,
): SessionOverviewAgentRow[] {
	/** 全部智能体 */
	const agents = Object.values(agentsById ?? {});
	if (agents.length === 0) {
		return [];
	}
	/** 子级索引 */
	const childrenByParent = new Map<string, AgentSessionSnapshotAgent[]>();
	/** 根集合 */
	const roots: AgentSessionSnapshotAgent[] = [];
	/** 排序：最近更新在前，同时间按 id 稳定排序 */
	const compare = (a: AgentSessionSnapshotAgent, b: AgentSessionSnapshotAgent): number =>
		b.updatedAt - a.updatedAt || a.id.localeCompare(b.id);
	for (const agent of agents) {
		const parentId = agent.parentAgentId;
		if (parentId && parentId !== agent.id && agentsById?.[parentId]) {
			const list = childrenByParent.get(parentId) ?? [];
			list.push(agent);
			childrenByParent.set(parentId, list);
		} else {
			roots.push(agent);
		}
	}
	roots.sort(compare);
	for (const list of childrenByParent.values()) {
		list.sort(compare);
	}
	/** 展平结果 */
	const rows: SessionOverviewAgentRow[] = [];
	/** 已访问集合（防止父子循环） */
	const visited = new Set<string>();
	/** 从起点按深度展平一层树 */
	const walk = (start: AgentSessionSnapshotAgent, depth: number): void => {
		/** 待访问栈 */
		const stack: { agent: AgentSessionSnapshotAgent; depth: number }[] = [{ agent: start, depth }];
		while (stack.length > 0) {
			const current = stack.pop();
			if (!current || visited.has(current.agent.id)) {
				continue;
			}
			visited.add(current.agent.id);
			const agent = current.agent;
			/** 结束时间（关闭优先，否则最近更新） */
			const endedAt = isFiniteNumber(agent.closedAt) ? agent.closedAt : agent.updatedAt;
			const durationMs =
				isFiniteNumber(agent.startedAt) && isFiniteNumber(endedAt)
					? Math.max(0, endedAt - agent.startedAt)
					: null;
			const usage = agent.usage;
			const totalTokens = usage
				? isFiniteNumber(usage.totalTokens)
					? usage.totalTokens
					: usage.inputTokens + usage.outputTokens
				: null;
			rows.push({ key: agent.id, agent, depth: current.depth, durationMs, totalTokens });
			const children = childrenByParent.get(agent.id) ?? [];
			for (let index = children.length - 1; index >= 0; index -= 1) {
				stack.push({ agent: children[index] as AgentSessionSnapshotAgent, depth: current.depth + 1 });
			}
		}
	};
	for (const root of roots) {
		walk(root, 0);
	}
	for (const agent of [...agents].sort(compare)) {
		if (!visited.has(agent.id)) {
			walk(agent, 0);
		}
	}
	return rows;
}

/** 汇总子智能体状态 */
export function buildAgentSummary(rows: readonly SessionOverviewAgentRow[]): SessionOverviewAgentSummary {
	const summary = { total: rows.length, running: 0, waitingInput: 0, completed: 0, failed: 0 };
	for (const { agent } of rows) {
		if (agent.status === 'running') {
			summary.running += 1;
		} else if (agent.status === 'waiting_input') {
			summary.waitingInput += 1;
		} else if (agent.status === 'completed') {
			summary.completed += 1;
		} else if (agent.status === 'failed') {
			summary.failed += 1;
		}
	}
	return summary;
}
