/** 会话末轮状态推导：真实消息终态 + 中断恢复标记映射为徽标状态 */
import { deriveThreadTurnStatus, type TurnStatusMessage } from '../threadTurnStatusCore';

/** 构造消息（角色 + 可选终态） */
function message(role: string, status?: string): TurnStatusMessage {
	return status ? { role, status } : { role };
}

describe('deriveThreadTurnStatus', () => {
	it('末条助手中止返回 aborted', () => {
		expect(
			deriveThreadTurnStatus([message('user'), message('assistant', 'aborted')], false),
		).toBe('aborted');
	});

	it('末条助手失败且命中中断恢复返回 interrupted', () => {
		expect(
			deriveThreadTurnStatus([message('user'), message('assistant', 'failed')], true),
		).toBe('interrupted');
	});

	it('末条助手失败但非中断恢复返回 error', () => {
		expect(
			deriveThreadTurnStatus([message('user'), message('assistant', 'failed')], false),
		).toBe('error');
	});

	it('末条助手正常完成不回溯历史失败轮', () => {
		expect(
			deriveThreadTurnStatus(
				[message('assistant', 'failed'), message('user'), message('assistant')],
				true,
			),
		).toBeUndefined();
	});

	it('无助手消息时无状态', () => {
		expect(deriveThreadTurnStatus([message('user')], true)).toBeUndefined();
		expect(deriveThreadTurnStatus([], false)).toBeUndefined();
	});

	it('尾部为用户消息时不复用上一轮旧状态', () => {
		expect(
			deriveThreadTurnStatus(
				[message('user'), message('assistant', 'aborted'), message('user')],
				false,
			),
		).toBeUndefined();
	});
});
