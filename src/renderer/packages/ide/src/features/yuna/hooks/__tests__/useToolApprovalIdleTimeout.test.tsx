// info 审批空闲超时 hook 测试：倒计时、超时单次回调、重置重新布防、未启用不触发

import { act, renderHook } from '@testing-library/react';
import { useToolApprovalIdleTimeout } from '../../../../../../agent-chat/src/hooks/useToolApprovalIdleTimeout';

describe('useToolApprovalIdleTimeout', () => {
	beforeEach(() => {
		jest.useFakeTimers();
		jest.setSystemTime(new Date('2026-01-01T00:00:00Z'));
	});

	afterEach(() => {
		jest.useRealTimers();
	});

	it('倒计时递减并在到期时回调一次', () => {
		const onTimeout = jest.fn();
		const { result } = renderHook(() =>
			useToolApprovalIdleTimeout({
				approvalId: 'ta:1',
				timeoutMs: 3000,
				eligible: true,
				onTimeout,
			}),
		);
		expect(result.current.remainingSeconds).toBe(3);
		act(() => {
			jest.advanceTimersByTime(1000);
		});
		expect(result.current.remainingSeconds).toBe(2);
		act(() => {
			jest.advanceTimersByTime(2000);
		});
		expect(result.current.expired).toBe(true);
		expect(onTimeout).toHaveBeenCalledTimes(1);
	});

	it('用户输入重置后重新布防', () => {
		const onTimeout = jest.fn();
		const { result } = renderHook(() =>
			useToolApprovalIdleTimeout({
				approvalId: 'ta:1',
				timeoutMs: 3000,
				eligible: true,
				onTimeout,
			}),
		);
		act(() => {
			jest.advanceTimersByTime(2000);
		});
		act(() => {
			result.current.reset();
		});
		expect(result.current.remainingSeconds).toBe(3);
		expect(result.current.expired).toBe(false);
		act(() => {
			jest.advanceTimersByTime(2000);
		});
		expect(onTimeout).not.toHaveBeenCalled();
	});

	it('未启用时不倒计时也不回调', () => {
		const onTimeout = jest.fn();
		const { result } = renderHook(() =>
			useToolApprovalIdleTimeout({
				approvalId: 'ta:1',
				timeoutMs: 3000,
				eligible: false,
				onTimeout,
			}),
		);
		expect(result.current.remainingSeconds).toBeNull();
		act(() => {
			jest.advanceTimersByTime(10_000);
		});
		expect(onTimeout).not.toHaveBeenCalled();
	});
});
