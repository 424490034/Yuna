/**
 * @jest-environment jsdom
 */
// info 消耗统计 hook 行为：乱序响应不覆盖新数据、失败保留上一份数据、卸载停止构建

import { act, renderHook, waitFor } from '@testing-library/react';
import type { CostDashboardResponse } from '../../../../../../agent-chat/src/types/costDashboard';
import { useCostDashboard } from '../../../../../../agent-chat/src/hooks/useCostDashboard';

/** axios post 桩（jest.mock 工厂引用变量需 mock 前缀） */
const mockPost = jest.fn();

jest.mock('../../../../../../agent-chat/src/vendor/renderer/packages/ide/src/config/setupAxios', () => ({
	axiosInstance: {
		// info 始终返回 Promise：停止构建调用在用例清理时也会触发，不能返回 undefined
		post: (...args: unknown[]) => Promise.resolve(mockPost(...args)),
	},
}));

/** 可手动结算的 Promise */
function deferred<T>(): { promise: Promise<T>; resolve: (value: T) => void } {
	let resolve: (value: T) => void = () => undefined;
	const promise = new Promise<T>((settle) => {
		resolve = settle;
	});
	return { promise, resolve };
}

/** 构造成功响应 */
function successResponse(total: number): { data: CostDashboardResponse } {
	const row = {
		currency: 'USD' as const,
		input: total,
		output: 0,
		cacheRead: 0,
		cacheWrite: 0,
		total,
		tokens: { input: total, output: 0, cacheRead: 0, cacheWrite: 0, total },
		turnCount: 1,
	};
	return {
		data: {
			ok: true,
			currency: 'USD',
			fromMs: 0,
			toMs: 1,
			totals: row,
			daily: [],
			weekly: [],
			monthly: [],
			byModel: [],
			byProvider: [],
			byPurpose: [],
			byKind: [],
			pricing: [],
			details: [],
			duplicatesSkipped: 0,
		},
	};
}

describe('useCostDashboard 刷新行为', () => {
	beforeEach(() => {
		mockPost.mockReset();
	});

	it('乱序返回时丢弃旧响应，保留最新区间数据', async () => {
		const first = deferred<{ data: CostDashboardResponse }>();
		const second = deferred<{ data: CostDashboardResponse }>();
		mockPost.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);

		const { result, rerender } = renderHook(
			({ period }: { period: 'month' | '7d' }) => useCostDashboard(period),
			{ initialProps: { period: 'month' } },
		);
		await waitFor(() => expect(mockPost).toHaveBeenCalledTimes(1));

		rerender({ period: '7d' });
		await waitFor(() => expect(mockPost).toHaveBeenCalledTimes(2));

		await act(async () => {
			second.resolve(successResponse(2));
			await second.promise;
		});
		const latest = result.current.data;
		expect(latest?.ok).toBe(true);

		// info 旧请求后到：序号不匹配，不得覆盖新数据
		await act(async () => {
			first.resolve(successResponse(1));
			await first.promise;
		});
		expect(result.current.data).toBe(latest);
	});

	it('刷新失败时保留上一份数据，不清空面板', async () => {
		mockPost.mockResolvedValueOnce(successResponse(1));
		const { result } = renderHook(() => useCostDashboard('month'));
		await waitFor(() => expect(result.current.data?.ok).toBe(true));
		const previous = result.current.data;

		mockPost.mockRejectedValueOnce(new Error('network'));
		await act(async () => {
			result.current.refresh();
		});

		expect(result.current.data).toBe(previous);
	});

	it('卸载时发送停止构建并携带本 hook 作用域', async () => {
		mockPost.mockResolvedValue(successResponse(1));
		const { unmount } = renderHook(() => useCostDashboard('month'));
		await waitFor(() => expect(mockPost).toHaveBeenCalled());

		unmount();

		const stopCall = mockPost.mock.calls.find(
			([, body]) =>
				(body as { action?: string } | undefined)?.action === 'usageStats:costDashboardStop',
		);
		expect(stopCall).toBeDefined();
		const payload = (stopCall?.[1] as { args?: Array<{ scope?: string }> } | undefined)?.args?.[0];
		expect(typeof payload?.scope).toBe('string');
		expect(payload?.scope?.length ?? 0).toBeGreaterThan(0);
	});
});
