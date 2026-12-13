/**
 * mcpConnectLifecycleCore 单测：尝试令牌归属、失效与空闲判定。
 */
import {
	beginMcpConnectAttempt,
	createMcpConnectAttempts,
	endMcpConnectAttempt,
	invalidateMcpConnectAttempt,
	isMcpConnectAttemptCurrent,
	isMcpServerIdle,
} from '../mcpConnectLifecycleCore';

describe('mcpConnectLifecycleCore', () => {
	it('开始时登记当前尝试，结束后回到空闲', () => {
		const state = createMcpConnectAttempts();
		const token = beginMcpConnectAttempt(state, 'a');
		expect(isMcpServerIdle(state, 'a')).toBe(false);
		expect(isMcpConnectAttemptCurrent(state, 'a', token)).toBe(true);
		endMcpConnectAttempt(state, 'a', token);
		expect(isMcpServerIdle(state, 'a')).toBe(true);
	});

	it('旧尝试在断开后不再为当前，且不会清理新尝试', () => {
		const state = createMcpConnectAttempts();
		const first = beginMcpConnectAttempt(state, 'a');
		invalidateMcpConnectAttempt(state, 'a');
		expect(isMcpConnectAttemptCurrent(state, 'a', first)).toBe(false);
		const second = beginMcpConnectAttempt(state, 'a');
		endMcpConnectAttempt(state, 'a', first);
		expect(isMcpConnectAttemptCurrent(state, 'a', second)).toBe(true);
	});

	it('不同 server 的空闲判定互不影响', () => {
		const state = createMcpConnectAttempts();
		beginMcpConnectAttempt(state, 'a');
		expect(isMcpServerIdle(state, 'a')).toBe(false);
		expect(isMcpServerIdle(state, 'b')).toBe(true);
	});
});
