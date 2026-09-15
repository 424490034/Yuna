import { chatMessagesListEqual, type ChatMessage } from '../threadTypes';

/** 构造消息（测试基线） */
function makeMsg(overrides: Partial<ChatMessage> = {}): ChatMessage {
	return {
		role: 'assistant',
		content: 'hello',
		...overrides,
	};
}

describe('chatMessagesListEqual', () => {
	it('引用相同直接判等', () => {
		const list = [makeMsg()];
		expect(chatMessagesListEqual(list, list)).toBe(true);
	});

	it('全字段相同（不同引用）判等', () => {
		expect(chatMessagesListEqual([makeMsg()], [makeMsg()])).toBe(true);
	});

	it('长度不等判不等', () => {
		expect(chatMessagesListEqual([makeMsg()], [])).toBe(false);
	});

	it('role 差异判不等', () => {
		expect(
			chatMessagesListEqual([makeMsg()], [makeMsg({ role: 'user' })]),
		).toBe(false);
	});

	it('content 差异判不等', () => {
		expect(
			chatMessagesListEqual([makeMsg()], [makeMsg({ content: 'world' })]),
		).toBe(false);
	});

	it('status 差异（undefined→aborted）判不等', () => {
		expect(
			chatMessagesListEqual([makeMsg()], [makeMsg({ status: 'aborted' })]),
		).toBe(false);
	});

	it('status 差异（failed→undefined）判不等', () => {
		expect(
			chatMessagesListEqual([makeMsg({ status: 'failed' })], [makeMsg()]),
		).toBe(false);
	});

	it('status 差异（failed→aborted）判不等', () => {
		expect(
			chatMessagesListEqual(
				[makeMsg({ status: 'failed' })],
				[makeMsg({ status: 'aborted' })],
			),
		).toBe(false);
	});

	it('多元素中间位置 status 差异判不等', () => {
		const a = [makeMsg({ content: '1' }), makeMsg({ content: '2' })];
		const b = [makeMsg({ content: '1' }), makeMsg({ content: '2', status: 'failed' })];
		expect(chatMessagesListEqual(a, b)).toBe(false);
	});
});
