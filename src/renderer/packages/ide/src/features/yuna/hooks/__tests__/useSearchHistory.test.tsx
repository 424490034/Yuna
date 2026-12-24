/**
 * useSearchHistory 测试：内存即时更新、落盘按防抖合并、卸载兜底写回。
 */
import { act, renderHook } from '@testing-library/react';
import { useSearchHistory, type SearchHistoryState } from '../../../../../../agent-chat/src/hooks/useSearchHistory';

/** settings:get / settings:set 桩 */
function makeShell() {
	const invoke = jest.fn(async (channel: string, payload?: unknown) => {
		void payload;
		if (channel === 'settings:get') {
			return { searchHistory: { query: [], replace: [], include: [], exclude: [] } };
		}
		return null;
	});
	return { invoke };
}

describe('useSearchHistory 防抖写盘', () => {
	beforeEach(() => {
		jest.useFakeTimers();
	});

	afterEach(() => {
		jest.useRealTimers();
	});

	it('连续 10 次记录只落盘一次，最终值为最新且去重置顶', async () => {
		const shell = makeShell();
		const { result } = renderHook(() => useSearchHistory(shell as unknown as NonNullable<Window['yunaShell']>));
		// info 等待挂载加载完成
		await act(async () => {
			await Promise.resolve();
		});
		shell.invoke.mockClear();

		act(() => {
			for (let index = 1; index <= 10; index += 1) {
				result.current.record('query', `k${index}`);
			}
		});
		// info 防抖窗口内不落盘
		expect(shell.invoke).not.toHaveBeenCalled();
		act(() => {
			jest.advanceTimersByTime(500);
		});

		const setCalls = shell.invoke.mock.calls.filter((call) => call[0] === 'settings:set');
		expect(setCalls).toHaveLength(1);
		const payload = setCalls[0]?.[1] as { searchHistory: SearchHistoryState } | undefined;
		expect(payload?.searchHistory.query[0]).toBe('k10');
		expect(payload?.searchHistory.query).toHaveLength(10);
	});

	it('卸载时把未落盘记录立即写回', async () => {
		const shell = makeShell();
		const { result, unmount } = renderHook(() => useSearchHistory(shell as unknown as NonNullable<Window['yunaShell']>));
		await act(async () => {
			await Promise.resolve();
		});
		shell.invoke.mockClear();
		act(() => {
			result.current.record('query', 'pending');
		});
		expect(shell.invoke).not.toHaveBeenCalled();
		act(() => {
			unmount();
		});
		const setCalls = shell.invoke.mock.calls.filter((call) => call[0] === 'settings:set');
		expect(setCalls).toHaveLength(1);
	});
});
