/**
 * 子 Agent 回复去重边界测试：aside 投递消息（后台任务结果卡片）不是真实用户消息，
 * 去重边界必须落在真实用户消息上，否则投递前的重复回复会被漏去重。
 */
import { filterDuplicateSubAgentReplies } from './subAgentChatProjection';
import type { ChatMessage } from '../types/threadTypes';
import type { AgentSessionSnapshotAgent } from '../types/agentSessionTypes';

/** 构造消息（测试基线，默认 assistant 角色） */
function makeMsg(overrides: Partial<ChatMessage> = {}): ChatMessage {
	return { role: 'assistant', content: 'x', ...overrides };
}

/** 构造 aside 投递消息（后台任务结果卡片） */
function makeAside(): ChatMessage {
	return makeMsg({
		role: 'user',
		content: '后台任务结果',
		meta: { asyncJob: { jobId: 'job-1', type: 'command', status: 'completed', startTime: 0, label: 'cmd' } },
	});
}

/** 构造子 Agent 快照条目（携带一条 assistant 回复，用于去重匹配） */
function makeAgent(reply: string): AgentSessionSnapshotAgent {
	return {
		id: 'ta-1',
		parentAgentId: null,
		parentToolCallId: 'call-1',
		title: 'task',
		runProfile: 'full',
		background: true,
		status: 'completed',
		lastOutputSummary: '',
		lastInputSummary: '',
		lastResultSummary: '',
		transcriptPath: null,
		startedAt: 0,
		updatedAt: 0,
		closedAt: 0,
		contextMode: 'none',
		contextTurns: null,
		childAgentIds: [],
		lastError: null,
		messages: [{ role: 'assistant', content: reply }],
	};
}

describe('filterDuplicateSubAgentReplies', () => {
	it('去重边界落在真实用户消息上：投递前的重复回复被隐藏', () => {
		const reply = '子任务回复';
		const messages: ChatMessage[] = [
			makeMsg({ role: 'user', content: 'Q' }),
			makeMsg({ role: 'assistant', content: reply }),
			makeAside(),
			makeMsg({ role: 'assistant', content: '投递轮回复' }),
		];
		const filtered = filterDuplicateSubAgentReplies(messages, { 'ta-1': makeAgent(reply) });
		// info 真实用户消息(index0)之后的重复回复(index1)应被隐藏
		expect(filtered.some((m) => m.content === reply)).toBe(false);
		// info 投递轮的非重复回复保留
		expect(filtered.some((m) => m.content === '投递轮回复')).toBe(true);
	});

	it('无子 Agent 时原样返回同一引用', () => {
		const messages: ChatMessage[] = [makeMsg({ role: 'user', content: 'Q' })];
		expect(filterDuplicateSubAgentReplies(messages, {})).toBe(messages);
	});
});
