// info useOfflineQueue 离线队列测试
// info 测试入队、出队、重放、队列满

import { renderHook, act } from '@testing-library/react';
import { useOfflineQueue } from '../useOfflineQueue';

// info 模拟 Storage 模块
jest.mock('../../../../../utils/storage', () => {
  const store: Record<string, string> = {};
  return {
    Storage: {
      get: jest.fn((key: string) => store[key] ?? null),
      set: jest.fn((key: string, value: string) => { store[key] = value; }),
      remove: jest.fn((key: string) => { delete store[key]; }),
    },
  };
});

describe('useOfflineQueue', () => {
  // info 每次测试前清理 mock
  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe('enqueue', () => {
    // info 测试入队
    it('应该成功入队条目', () => {
      const processFn = jest.fn();
      const { result } = renderHook(() =>
        useOfflineQueue<string>(processFn, { storageKey: 'test-queue' }),
      );

      act(() => {
        result.current.enqueue('draft:save', 'data-1');
      });

      expect(result.current.size).toBe(1);
      expect(result.current.queue[0].operation).toBe('draft:save');
      expect(result.current.queue[0].data).toBe('data-1');
    });

    // info 测试多次入队
    it('应该支持多次入队', () => {
      const processFn = jest.fn();
      const { result } = renderHook(() =>
        useOfflineQueue<string>(processFn, { storageKey: 'test-queue-2' }),
      );

      act(() => {
        result.current.enqueue('draft:save', 'data-1');
        result.current.enqueue('draft:save', 'data-2');
        result.current.enqueue('quickPhrase:create', 'data-3');
      });

      expect(result.current.size).toBe(3);
    });

    // info 测试队列满时移除最旧条目
    it('队列满时应该移除最旧的条目', () => {
      const processFn = jest.fn();
      const { result } = renderHook(() =>
        useOfflineQueue<string>(processFn, {
          maxQueueSize: 2,
          storageKey: 'test-queue-3',
        }),
      );

      act(() => {
        result.current.enqueue('op:1', 'data-1');
        result.current.enqueue('op:2', 'data-2');
        result.current.enqueue('op:3', 'data-3');
      });

      expect(result.current.size).toBe(2);
      expect(result.current.queue[0].operation).toBe('op:2');
      expect(result.current.queue[1].operation).toBe('op:3');
    });
  });

  describe('dequeue', () => {
    // info 测试出队
    it('应该成功出队指定条目', () => {
      const processFn = jest.fn();
      const { result } = renderHook(() =>
        useOfflineQueue<string>(processFn, { storageKey: 'test-queue-4' }),
      );

      act(() => {
        result.current.enqueue('op:1', 'data-1');
        result.current.enqueue('op:2', 'data-2');
      });

      const idToRemove = result.current.queue[0].id;
      act(() => {
        result.current.dequeue(idToRemove);
      });

      expect(result.current.size).toBe(1);
      expect(result.current.queue[0].operation).toBe('op:2');
    });
  });

  describe('clear', () => {
    // info 测试清空队列
    it('应该清空整个队列', () => {
      const processFn = jest.fn();
      const { result } = renderHook(() =>
        useOfflineQueue<string>(processFn, { storageKey: 'test-queue-5' }),
      );

      act(() => {
        result.current.enqueue('op:1', 'data-1');
        result.current.enqueue('op:2', 'data-2');
      });

      expect(result.current.size).toBe(2);

      act(() => {
        result.current.clear();
      });

      expect(result.current.size).toBe(0);
    });
  });

  describe('replay', () => {
    // info 测试重放队列
    it('应该成功重放所有条目', async () => {
      const processFn = jest.fn().mockResolvedValue(undefined);
      const { result } = renderHook(() =>
        useOfflineQueue<string>(processFn, {
          storageKey: 'test-queue-6',
          replayIntervalMs: 100,
        }),
      );

      act(() => {
        result.current.enqueue('op:1', 'data-1');
        result.current.enqueue('op:2', 'data-2');
      });

      await act(async () => {
        await result.current.replay();
      });

      expect(processFn).toHaveBeenCalledTimes(2);
      expect(result.current.size).toBe(0);
    });

    // info 测试失败条目重试
    it('失败的条目应该重试', async () => {
      const processFn = jest
        .fn()
        .mockRejectedValueOnce(new Error('失败'))
        .mockResolvedValueOnce(undefined);

      const { result } = renderHook(() =>
        useOfflineQueue<string>(processFn, {
          storageKey: 'test-queue-7',
          maxRetries: 2,
          replayIntervalMs: 100,
        }),
      );

      act(() => {
        result.current.enqueue('op:1', 'data-1');
      });

      // info 第一次重放失败
      await act(async () => {
        await result.current.replay();
      });

      expect(processFn).toHaveBeenCalledTimes(1);
      expect(result.current.size).toBe(1); // info 仍在队列中

      // info 第二次重放成功
      await act(async () => {
        await result.current.replay();
      });

      expect(processFn).toHaveBeenCalledTimes(2);
      expect(result.current.size).toBe(0); // info 已处理
    });
  });
});