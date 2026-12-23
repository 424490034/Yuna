// info agentSessionSelection 单测：自动跟随最新活跃子任务的选择规则
import {
	isActiveAgent,
	normalizeSelectedAgentId,
	pickSelectedAgentId,
} from '../../../../../../agent-chat/src/utils/agentSessionSelection';
import type { AgentSessionSnapshotAgent } from '../../../../../../agent-chat/src/types/agentSessionTypes';

function agent(
	id: string,
	status: AgentSessionSnapshotAgent['status'],
	updatedAt: number
): AgentSessionSnapshotAgent {
	return { id, status, updatedAt } as AgentSessionSnapshotAgent;
}

describe('isActiveAgent', () => {
	it('running / waiting_input 为活跃', () => {
		expect(isActiveAgent(agent('a', 'running', 1))).toBe(true);
		expect(isActiveAgent(agent('a', 'waiting_input', 1))).toBe(true);
		expect(isActiveAgent(agent('a', 'completed', 1))).toBe(false);
		expect(isActiveAgent(null)).toBe(false);
	});
});

describe('pickSelectedAgentId', () => {
	it('当前选中仍活跃 → 保留', () => {
		const agents = { a: agent('a', 'running', 1), b: agent('b', 'running', 9) };
		expect(pickSelectedAgentId('a', agents)).toBe('a');
	});

	it('当前选中非活跃 → 跟随最新活跃项', () => {
		const agents = {
			a: agent('a', 'completed', 1),
			b: agent('b', 'running', 5),
			c: agent('c', 'running', 9),
		};
		expect(pickSelectedAgentId('a', agents)).toBe('c');
	});

	it('无活跃项 → 回落最近更新', () => {
		const agents = { a: agent('a', 'completed', 1), b: agent('b', 'failed', 9) };
		expect(pickSelectedAgentId('a', agents)).toBe('a');
		expect(pickSelectedAgentId(null, agents)).toBe('b');
	});

	it('空表 → null', () => {
		expect(pickSelectedAgentId(null, {})).toBeNull();
	});
});

describe('normalizeSelectedAgentId', () => {
	it('有效选中保留，无效回落最近更新', () => {
		const agents = { a: agent('a', 'completed', 2), b: agent('b', 'completed', 8) };
		expect(normalizeSelectedAgentId('a', agents)).toBe('a');
		expect(normalizeSelectedAgentId('zzz', agents)).toBe('b');
	});
});
