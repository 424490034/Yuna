// info 事件驱动刷新 hook 契约测试：事件合帧、兜底轮询、卸载清理、禁用短路

import { act, renderHook } from '@testing-library/react';
import { useEventDrivenRefresh } from '../../../../../../agent-chat/src/hooks/useEventDrivenRefresh';

describe('useEventDrivenRefresh', () => {
	beforeEach(() => {
		jest.useFakeTimers();
	});

	afterEach(() => {
		jest.useRealTimers();
	});

	it('挂载即首次刷新，事件到达后 500ms 合帧只刷新一次', () => {
		const refresh = jest.fn();
		let onChange: (() => void) | undefined;
		const subscribe = jest.fn((callback: () => void) => {
			onChange = callback;
			return jest.fn();
		});

		renderHook(() =>
			useEventDrivenRefresh({ enabled: true, fallbackMs: 0, refresh, subscribe }),
		);
		expect(refresh).toHaveBeenCalledTimes(1);

		act(() => {
			onChange?.();
			onChange?.();
			onChange?.();
		});
		expect(refresh).toHaveBeenCalledTimes(1);

		act(() => {
			jest.advanceTimersByTime(500);
		});
		expect(refresh).toHaveBeenCalledTimes(2);
	});

	it('兜底轮询按配置间隔触发', () => {
		const refresh = jest.fn();
		renderHook(() =>
			useEventDrivenRefresh({ enabled: true, fallbackMs: 30_000, refresh }),
		);
		expect(refresh).toHaveBeenCalledTimes(1);

		act(() => {
			jest.advanceTimersByTime(30_000);
		});
		expect(refresh).toHaveBeenCalledTimes(2);

		act(() => {
			jest.advanceTimersByTime(30_000);
		});
		expect(refresh).toHaveBeenCalledTimes(3);
	});

	it('卸载清理定时器与事件订阅，之后不再刷新', () => {
		const refresh = jest.fn();
		const unsubscribe = jest.fn();
		const subscribe = jest.fn(() => unsubscribe);

		const { unmount } = renderHook(() =>
			useEventDrivenRefresh({
				enabled: true,
				fallbackMs: 1_000,
				refresh,
				subscribe,
			}),
		);
		expect(refresh).toHaveBeenCalledTimes(1);

		unmount();
		expect(unsubscribe).toHaveBeenCalledTimes(1);

		act(() => {
			jest.advanceTimersByTime(5_000);
		});
		expect(refresh).toHaveBeenCalledTimes(1);
	});

	it('禁用时不刷新、不订阅、不轮询', () => {
		const refresh = jest.fn();
		const subscribe = jest.fn(() => jest.fn());

		renderHook(() =>
			useEventDrivenRefresh({
				enabled: false,
				fallbackMs: 1_000,
				refresh,
				subscribe,
			}),
		);

		act(() => {
			jest.advanceTimersByTime(5_000);
		});
		expect(refresh).not.toHaveBeenCalled();
		expect(subscribe).not.toHaveBeenCalled();
	});
});
