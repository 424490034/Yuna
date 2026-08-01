// info useRetry 重试机制测试
// info 测试指数退避、最大重试次数、取消、重试条件

import { renderHook } from '@testing-library/react';
import { useRetry } from '../useRetry';
import { SyncApiError } from '../apiClient';

describe('useRetry', () => {
  // info 每次测试前清理
  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe('executeWithRetry', () => {
    // info 测试成功时不重试
    it('成功时应该直接返回结果', async () => {
      const { result } = renderHook(() => useRetry());
      const fn = jest.fn().mockResolvedValue('success');

      const value = await result.current.executeWithRetry(fn);
      expect(value).toBe('success');
      expect(fn).toHaveBeenCalledTimes(1);
    });

    // info 测试失败后重试
    it('失败后应该重试', async () => {
      const { result } = renderHook(() => useRetry());
      const fn = jest
        .fn()
        .mockRejectedValueOnce(new Error('失败1'))
        .mockRejectedValueOnce(new Error('失败2'))
        .mockResolvedValue('success');

      const value = await result.current.executeWithRetry(fn, {
        maxRetries: 3,
        initialDelayMs: 10,
      });

      expect(value).toBe('success');
      expect(fn).toHaveBeenCalledTimes(3);
    });

    // info 测试超过最大重试次数
    it('超过最大重试次数后应该抛出错误', async () => {
      const { result } = renderHook(() => useRetry());
      const fn = jest.fn().mockRejectedValue(new Error('持续失败'));

      await expect(
        result.current.executeWithRetry(fn, {
          maxRetries: 2,
          initialDelayMs: 10,
        }),
      ).rejects.toThrow('持续失败');

      // info 1 次初始 + 2 次重试 = 3 次
      expect(fn).toHaveBeenCalledTimes(3);
    });

    // info 测试不可重试的错误
    it('不可重试的错误应该直接抛出', async () => {
      const { result } = renderHook(() => useRetry());
      const fn = jest.fn().mockRejectedValue(
        new SyncApiError('VALIDATION_ERROR', '校验失败'),
      );

      await expect(
        result.current.executeWithRetry(fn, {
          maxRetries: 3,
          initialDelayMs: 10,
          retryableErrors: ['TIMEOUT', 'INTERNAL_ERROR'],
        }),
      ).rejects.toThrow(SyncApiError);

      // info 不可重试，只调用一次
      expect(fn).toHaveBeenCalledTimes(1);
    });

    // info 测试重试回调
    it('重试时应该触发 onRetry 回调', async () => {
      const { result } = renderHook(() => useRetry());
      const onRetry = jest.fn();
      const fn = jest
        .fn()
        .mockRejectedValueOnce(new Error('失败'))
        .mockResolvedValue('success');

      await result.current.executeWithRetry(fn, {
        maxRetries: 3,
        initialDelayMs: 10,
        onRetry,
      });

      expect(onRetry).toHaveBeenCalledTimes(1);
      expect(onRetry).toHaveBeenCalledWith(1, expect.any(Error));
    });

    // info 测试取消
    it('取消后应该抛出错误', async () => {
      const { result } = renderHook(() => useRetry());
      const fn = jest.fn().mockRejectedValue(new Error('失败'));

      const executePromise = result.current.executeWithRetry(fn, {
        maxRetries: 5,
        initialDelayMs: 100,
      });

      // info 立即取消
      result.current.cancel();

      await expect(executePromise).rejects.toThrow('已取消');
    });
  });
});