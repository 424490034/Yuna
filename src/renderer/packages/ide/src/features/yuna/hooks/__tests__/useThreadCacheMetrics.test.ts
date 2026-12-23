import { renderHook, waitFor } from '@testing-library/react';
import { axiosInstance } from '../../../../../../agent-chat/src/vendor/renderer/packages/ide/src/config/setupAxios';
import { useThreadCacheMetrics } from '../../../../../../agent-chat/src/hooks/useThreadCacheMetrics';

// info axios 桩：只断言 RPC 载荷与返回值映射
jest.mock('../../../../../../agent-chat/src/vendor/renderer/packages/ide/src/config/setupAxios', () => ({
	axiosInstance: { post: jest.fn() },
}));

const postMock = axiosInstance.post as jest.MockedFunction<typeof axiosInstance.post>;

describe('useThreadCacheMetrics', () => {
	beforeEach(() => {
		postMock.mockReset();
	});

	it('按字符串 threadId 调用 threadMetrics 并映射指标', async () => {
		postMock.mockResolvedValue({
			data: {
				ok: true,
				metrics: {
					turns: 2,
					inputTokens: 1000,
					cacheReadTokens: 600,
					cacheWriteTokens: 100,
					hitRate: 60,
					warmRequests: 1,
					warmCacheReadTokens: 50,
				},
			},
		} as never);

		const { result } = renderHook(() => useThreadCacheMetrics('thread-1'));

		await waitFor(() => expect(result.current?.turns).toBe(2));
		expect(postMock).toHaveBeenCalledWith(
			expect.any(String),
			expect.objectContaining({
				action: 'usageStats:threadMetrics',
				args: ['thread-1'],
			}),
		);
		expect(result.current).toMatchObject({
			hitRate: 60,
			cacheReadTokens: 600,
			inputTokens: 1000,
		});
	});

	it('空 threadId 不发请求', () => {
		renderHook(() => useThreadCacheMetrics(''));
		expect(postMock).not.toHaveBeenCalled();
	});

	it('统计关闭或失败时返回 null', async () => {
		postMock.mockResolvedValue({ data: { ok: true, metrics: { turns: 0 } } } as never);
		const { result } = renderHook(() => useThreadCacheMetrics('thread-2'));
		await waitFor(() => expect(result.current).toBeNull());
	});
});

describe('useThreadCacheMetrics 事件驱动刷新', () => {
  /** 捕获的用量版本变更回调 */
  let trigger: (() => void) | undefined;
  /** 取消订阅桩 */
  const unsubscribe = jest.fn();

  beforeEach(() => {
    postMock.mockReset();
    trigger = undefined;
    unsubscribe.mockReset();
    window.yunaShell = {
      subscribeUsageStatsChanged: jest.fn((callback: () => void) => {
        trigger = callback;
        return unsubscribe;
      }),
    } as unknown as typeof window.yunaShell;
  });

  afterEach(() => {
    window.yunaShell = undefined;
  });

  it('用量版本事件到达后合帧刷新指标，卸载取消订阅', async () => {
    postMock.mockResolvedValue({
      data: { ok: true, metrics: { turns: 1 } },
    } as never);

    const { unmount } = renderHook(() => useThreadCacheMetrics('thread-1'));
    await waitFor(() => expect(postMock).toHaveBeenCalledTimes(1));

    trigger?.();
    await waitFor(() => expect(postMock).toHaveBeenCalledTimes(2), { timeout: 2000 });

    unmount();
    expect(unsubscribe).toHaveBeenCalledTimes(1);
  });
});
