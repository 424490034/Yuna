import { renderHook, waitFor } from '@testing-library/react';
import { axiosInstance } from '../../../../config/setupAxios';
import { useThreadCacheMetrics } from '../useThreadCacheMetrics';

// info axios 桩：只断言 RPC 载荷与返回值映射
jest.mock('../../../../config/setupAxios', () => ({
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
