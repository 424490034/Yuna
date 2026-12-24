/**
 * 消息行稳定 key 测试：有落库 id 时按 id 稳定，缺失时回退下标。
 */
import { buildChatRowId } from '../../../../../../agent-chat/src/utils/chatRowKey';

describe('buildChatRowId', () => {
	it('有落库 id 时与下标无关', () => {
		const first = buildChatRowId('thread-1:agent', { id: 'm-1' }, 3);
		const second = buildChatRowId('thread-1:agent', { id: 'm-1' }, 9);
		expect(first).toBe('row-thread-1:agent-msg-m-1');
		expect(second).toBe(first);
	});

	it('无 id 的乐观消息回退下标', () => {
		expect(buildChatRowId('thread-1:agent', {}, 2)).toBe('row-thread-1:agent-idx-2');
	});

	it('不同会话渲染键互相隔离', () => {
		expect(buildChatRowId('thread-1:ask', { id: 'm-1' }, 0)).not.toBe(
			buildChatRowId('thread-2:ask', { id: 'm-1' }, 0)
		);
	});
});
