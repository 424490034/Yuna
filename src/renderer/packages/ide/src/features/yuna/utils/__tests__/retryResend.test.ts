/**
 * 重试/内联重发工具测试：
 * 1. 展示下标与宿主列表错位时按助手消息 id 定位；
 * 2. 越界下标夹取，脏 parts 不抛错；
 * 3. 外部 focus 仅在线程真实切换时重置内联态。
 */
import type { ChatMessage } from '../../../../../../agent-chat/src/types/threadTypes';
import type { UserMessagePart } from '../../../../../../agent-chat/src/utils/messageParts';
import {
	buildRetryResendSegments,
	clampResendIndex,
	resolveRetryUserMessage,
	shouldResetInlineResendOnThreadChange,
} from '../../../../../../agent-chat/src/utils/retryResend';

/** 构造消息 */
function msg(role: ChatMessage['role'], content: string, extra: Partial<ChatMessage> = {}): ChatMessage {
	return { role, content, ...extra };
}

describe('resolveRetryUserMessage', () => {
	it('展示下标错位时按失败助手消息 id 定位最近的用户消息', () => {
		const messages = [
			msg('user', '第一问', { id: 'u1' }),
			msg('assistant', '第一答', { id: 'a1' }),
			msg('user', '第二问', { id: 'u2' }),
			msg('assistant', '失败答复', { id: 'a2', status: 'failed' }),
		];
		// info 展示列表只剩 [u2, a2] 时助手下标为 1，但宿主列表下标为 3
		const target = resolveRetryUserMessage({ messages, assistantMessageIndex: 1, assistantMessageId: 'a2' });
		expect(target?.userIndex).toBe(2);
		expect(target?.userMessage.id).toBe('u2');
	});

	it('助手下标越界时夹取且仍能找回前序用户消息', () => {
		const messages = [msg('user', '问', { id: 'u1' }), msg('assistant', '答', { id: 'a1', status: 'failed' })];
		const target = resolveRetryUserMessage({ messages, assistantMessageIndex: 999 });
		expect(target?.userIndex).toBe(0);
	});

	it('失败助手之前无用户消息时回落最近一条可重发用户消息', () => {
		const messages = [msg('assistant', '异常', { id: 'a1', status: 'failed' }), msg('user', '后置问', { id: 'u1' })];
		const target = resolveRetryUserMessage({ messages, assistantMessageIndex: 0 });
		expect(target?.userIndex).toBe(1);
	});

	it('空列表返回 null', () => {
		expect(resolveRetryUserMessage({ messages: [], assistantMessageIndex: 0 })).toBeNull();
	});
});

describe('buildRetryResendSegments', () => {
	it('脏 parts（null/缺 kind）不抛错并回落到正文', () => {
		const segments = buildRetryResendSegments({
			content: '原始正文',
			parts: [null, { kind: 123 }] as unknown as UserMessagePart[],
		});
		expect(segments).toHaveLength(1);
		expect(segments[0]).toMatchObject({ kind: 'text', text: '原始正文' });
	});

	it('合法 parts 正常重建', () => {
		const segments = buildRetryResendSegments({
			content: '任意',
			parts: [{ kind: 'text', text: '结构化正文' }],
		});
		expect(segments[0]).toMatchObject({ kind: 'text', text: '结构化正文' });
	});

	it('slash 命令正文可解析为命令片段', () => {
		const segments = buildRetryResendSegments({ content: '/compact', knownSlashCommands: ['compact'] });
		expect(segments.some((segment) => segment.kind === 'command')).toBe(true);
	});
});

describe('clampResendIndex', () => {
	it('负值/超界/空值都夹取到合法范围', () => {
		expect(clampResendIndex(-3, 5)).toBe(0);
		expect(clampResendIndex(99, 5)).toBe(5);
		expect(clampResendIndex(null, 5)).toBe(5);
		expect(clampResendIndex(2, 5)).toBe(2);
	});
});

describe('shouldResetInlineResendOnThreadChange', () => {
	it('同线程聚焦不重置，真实切换才重置', () => {
		expect(shouldResetInlineResendOnThreadChange('t1', 't1')).toBe(false);
		expect(shouldResetInlineResendOnThreadChange('t1', 't2')).toBe(true);
		expect(shouldResetInlineResendOnThreadChange('t1', null)).toBe(false);
	});
});
