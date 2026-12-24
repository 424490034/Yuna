/**
 * 轮次锚点选择测试：aside 投递消息（后台任务结果卡片）不得作为用户轮次锚点。
 * 该锚点驱动 sticky 置顶与 tail spacer，误选会导致卡片吸顶覆盖真实用户消息。
 */
import { findLatestTurnStartUserIndex } from '../../../../../agent-chat/src/utils/agentTurnFocus';
import type { ChatMessage } from '../../../../../agent-chat/src/types/threadTypes';

/** 构造消息（测试基线，默认 user 角色） */
function makeMsg(overrides: Partial<ChatMessage> = {}): ChatMessage {
	return { role: 'user', content: 'hi', ...overrides };
}

/** 构造 aside 投递消息（后台任务结果卡片） */
function makeAside(jobId = 'job-1'): ChatMessage {
	return makeMsg({
		content: '后台任务结果',
		meta: { asyncJob: { jobId, type: 'command', status: 'completed', startTime: 0, label: 'cmd' } },
	});
}

describe('findLatestTurnStartUserIndex', () => {
	it('跳过末尾的 aside 投递消息，锚定上一个真实用户消息', () => {
		const messages = [makeMsg({ content: 'Q' }), makeMsg({ role: 'assistant', content: 'A' }), makeAside()];
		expect(findLatestTurnStartUserIndex(messages, 'agent')).toBe(0);
	});

	it('仅含 aside 投递消息时返回 null（无真实用户轮可锚定）', () => {
		expect(findLatestTurnStartUserIndex([makeAside()], 'agent')).toBeNull();
	});

	it('普通最新用户消息照常锚定', () => {
		const messages = [makeMsg({ content: 'Q1' }), makeMsg({ content: 'Q2' })];
		expect(findLatestTurnStartUserIndex(messages, 'agent')).toBe(1);
	});

	it('aside 之后的真实用户消息优先锚定（新提问不受旧投递影响）', () => {
		const messages = [makeMsg({ content: 'Q1' }), makeAside(), makeMsg({ content: 'Q2' })];
		expect(findLatestTurnStartUserIndex(messages, 'agent')).toBe(2);
	});

	it('team 模式下有补充内容时锚定真实用户消息（跳过 aside）', () => {
		const messages = [makeMsg({ content: 'Q' }), makeAside()];
		expect(findLatestTurnStartUserIndex(messages, 'team', true)).toBe(0);
	});

	it('team 模式下无补充内容返回 null', () => {
		const messages = [makeMsg({ content: 'Q' }), makeAside()];
		expect(findLatestTurnStartUserIndex(messages, 'team', false)).toBeNull();
	});
});
