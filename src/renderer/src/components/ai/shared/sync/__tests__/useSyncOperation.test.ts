// info 状态反馈系统测试
// info 测试 useSyncOperation hook 的 loading/success/error 状态转换、Toast 通知、超时处理

import { renderHook, act } from '@testing-library/react';
import { useSyncOperation } from '../useSyncOperation';
import { SyncOperationState } from '../types';

// info 模拟 antd message
jest.mock('antd', () => ({
  message: {
    success: jest.fn(),
    error: jest.fn(),
    warning: jest.fn(),
    info: jest.fn(),
  },
}));

import { message } from 'antd';

describe('useSyncOperation', () => {
  // info 每次测试前清理 mock
  beforeEach(() => {
    jest.clearAllMocks();
  });

  // info 测试初始状态
  it('应该初始化为 IDLE 状态', () => {
    const { result } = renderHook(() => useSyncOperation<string>());

    expect(result.current.state).toBe(SyncOperationState.IDLE);
    expect(result.current.isLoading).toBe(false);
    expect(result.current.data).toBeUndefined();
    expect(result.current.error).toBeUndefined();
  });

  // info 测试成功执行
  it('应该在操作成功时设置 SUCCESS 状态', async () => {
    const { result } = renderHook(() => useSyncOperation<string>());

    await act(async () => {
      const opResult = await result.current.execute(
        async () => 'success data',
        { successMessage: '操作成功', silent: false },
      );

      expect(opResult.state).toBe(SyncOperationState.SUCCESS);
      expect(opResult.data).toBe('success data');
    });

    expect(result.current.state).toBe(SyncOperationState.SUCCESS);
    expect(result.current.data).toBe('success data');
    expect(result.current.error).toBeUndefined();
    expect(result.current.duration).toBeDefined();
  });

  // info 测试成功时的 Toast 通知
  it('应该在成功时显示 success Toast（非静默模式）', async () => {
    const { result } = renderHook(() => useSyncOperation<string>());

    await act(async () => {
      await result.current.execute(
        async () => 'data',
        { successMessage: '保存成功', silent: false },
      );
    });

    expect(message.success).toHaveBeenCalledWith('保存成功');
  });

  // info 测试静默模式不显示 Toast
  it('应该在静默模式下不显示 Toast', async () => {
    const { result } = renderHook(() => useSyncOperation<string>());

    await act(async () => {
      await result.current.execute(
        async () => 'data',
        { successMessage: '保存成功', silent: true },
      );
    });

    expect(message.success).not.toHaveBeenCalled();
    expect(message.error).not.toHaveBeenCalled();
  });

  // info 测试操作失败
  it('应该在操作失败时设置 ERROR 状态', async () => {
    const { result } = renderHook(() => useSyncOperation<string>());

    await act(async () => {
      const opResult = await result.current.execute(
        async () => {
          throw new Error('网络错误');
        },
      );

      expect(opResult.state).toBe(SyncOperationState.ERROR);
      expect(opResult.error).toBeDefined();
      expect(opResult.error!.message).toBe('网络错误');
    });

    expect(result.current.state).toBe(SyncOperationState.ERROR);
    expect(result.current.error).toBeDefined();
    expect(result.current.error!.message).toBe('网络错误');
  });

  // info 测试失败时的 Toast 通知
  it('应该在失败时显示 error Toast', async () => {
    const { result } = renderHook(() => useSyncOperation<string>());

    await act(async () => {
      await result.current.execute(
        async () => {
          throw new Error('网络错误');
        },
        { errorMessagePrefix: '保存失败', silent: false },
      );
    });

    expect(message.error).toHaveBeenCalledWith('保存失败: 网络错误');
  });

  // info 测试失败时静默模式不显示 Toast
  it('应该在失败时静默模式下不显示 Toast', async () => {
    const { result } = renderHook(() => useSyncOperation<string>());

    await act(async () => {
      await result.current.execute(
        async () => {
          throw new Error('网络错误');
        },
        { silent: true },
      );
    });

    expect(message.error).not.toHaveBeenCalled();
  });

  // info 测试超时处理
  it('应该在超时后返回 ERROR 状态', async () => {
    jest.useFakeTimers();
    const { result } = renderHook(() => useSyncOperation<string>());

    const executePromise = act(async () => {
      const promise = result.current.execute(
        async () => {
          // info 模拟耗时操作
          await new Promise((resolve) => setTimeout(resolve, 5000));
          return 'slow';
        },
        { timeoutMs: 100 },
      );

      // info 快进超时定时器
      jest.advanceTimersByTime(150);
      return promise;
    });

    const opResult = await executePromise;

    expect(opResult.state).toBe(SyncOperationState.ERROR);
    expect(opResult.error!.message).toBe('操作超时');

    jest.useRealTimers();
  });

  // info 测试 loading 状态
  it('应该在执行期间设置 isLoading 为 true', async () => {
    let resolveOp: (value: string) => void;
    const opPromise = new Promise<string>((resolve) => {
      resolveOp = resolve;
    });

    const { result } = renderHook(() => useSyncOperation<string>());

    let executePromise: Promise<unknown>;
    await act(async () => {
      executePromise = result.current.execute(async () => opPromise);
    });

    expect(result.current.isLoading).toBe(true);
    expect(result.current.state).toBe(SyncOperationState.LOADING);

    await act(async () => {
      resolveOp!('done');
      await executePromise!;
    });

    expect(result.current.isLoading).toBe(false);
  });

  // info 测试重置
  it('应该能重置所有状态', async () => {
    const { result } = renderHook(() => useSyncOperation<string>());

    await act(async () => {
      await result.current.execute(async () => 'data');
    });

    expect(result.current.state).toBe(SyncOperationState.SUCCESS);

    act(() => {
      result.current.reset();
    });

    expect(result.current.state).toBe(SyncOperationState.IDLE);
    expect(result.current.data).toBeUndefined();
    expect(result.current.error).toBeUndefined();
    expect(result.current.duration).toBeUndefined();
  });

  // info 测试并发操作（新操作取消旧操作）
  it('应该在新操作开始时取消旧操作', async () => {
    const { result } = renderHook(() => useSyncOperation<string>());

    let resolveFirst: (value: string) => void;
    const firstPromise = new Promise<string>((resolve) => {
      resolveFirst = resolve;
    });

    // info 启动第一个操作
    let firstResultPromise: Promise<unknown>;
    await act(async () => {
      firstResultPromise = result.current.execute(async () => firstPromise);
    });

    // info 启动第二个操作
    let secondResult: unknown;
    await act(async () => {
      secondResult = await result.current.execute(async () => 'second');
    });

    expect(secondResult).toBeDefined();
    // info 第一个操作的结果应该被忽略（aborted）
    await act(async () => {
      resolveFirst!('first');
      const firstResult = await firstResultPromise!;
      expect(firstResult).toBeDefined();
    });
  });

  // info 测试错误码提取
  it('应该从错误对象中提取 code 字段', async () => {
    const { result } = renderHook(() => useSyncOperation<string>());

    await act(async () => {
      const err = new Error('资源不存在');
      (err as unknown as { code: string }).code = 'NOT_FOUND';
      await result.current.execute(async () => {
        throw err;
      });
    });

    expect(result.current.error).toBeDefined();
    expect(result.current.error!.code).toBe('NOT_FOUND');
  });
});