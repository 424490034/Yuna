import { act, renderHook } from '@testing-library/react';
import { useSessionOverviewClock } from '../useSessionOverviewClock';

describe('useSessionOverviewClock', () => {
	beforeEach(() => {
		jest.useFakeTimers();
		jest.setSystemTime(new Date('2026-01-01T00:00:00.000Z'));
	});
	afterEach(() => {
		jest.useRealTimers();
	});

	it('未激活时不更新时间，激活后立即刷新并每秒递增', () => {
		const { result, rerender } = renderHook(({ active }) => useSessionOverviewClock(active), {
			initialProps: { active: false },
		});
		const initial = result.current;
		act(() => {
			jest.advanceTimersByTime(3000);
		});
		expect(result.current).toBe(initial);
		rerender({ active: true });
		expect(result.current).toBe(Date.now());
		act(() => {
			jest.advanceTimersByTime(1000);
		});
		expect(result.current).toBe(initial + 3000 + 1000);
		act(() => {
			jest.advanceTimersByTime(1000);
		});
		expect(result.current).toBe(initial + 3000 + 2000);
	});
});
