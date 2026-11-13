import Aria2StorageOperationManager from '../Aria2StorageOperationManager';
import { aria2Logger } from '../../../logger';
import type {
  BtStorageRunParams,
  BtStorageRunResult,
  BtStorageRunner,
} from '../../types/btStorage';

/** 等待一轮异步任务完成 */
const flush = (): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, 0);
  });

/**
 * 构造成功执行器
 * @returns 执行器 mock
 */
const createSuccessRunner = (): jest.MockedFunction<BtStorageRunner> =>
  jest.fn().mockResolvedValue({ path: 'C:/new/demo', newGid: 'gid-2' });

/**
 * 构造挂起执行器
 * @param onSignal 捕获取消信号
 * @returns 执行器
 */
const createPendingRunner = (
  onSignal?: (signal: AbortSignal) => void,
): BtStorageRunner => {
  return (params: BtStorageRunParams) => {
    onSignal?.(params.signal);
    return new Promise<BtStorageRunResult>(() => {
      // 保持挂起直到外部取消
    });
  };
};

describe('Aria2StorageOperationManager', () => {
  it('启动后立即返回标识并给出初始快照', async () => {
    const runner = createSuccessRunner();
    const manager = new Aria2StorageOperationManager({ runner });

    const { operationId } = manager.start({ gid: 'gid-1', mode: 'move' });
    expect(operationId).toBeTruthy();
    expect(manager.get(operationId)).toMatchObject({
      id: operationId,
      taskId: 'gid-1',
      mode: 'move',
      phase: 'prepared',
      state: 'running',
      path: '',
      checkedPieces: 0,
      totalPieces: 0,
      validPieces: 0,
      movedFiles: 0,
      totalFiles: 0,
    });

    await flush();
    expect(manager.get(operationId)).toMatchObject({
      phase: 'completed',
      state: 'success',
      path: 'C:/new/demo',
      newGid: 'gid-2',
    });
    manager.dispose();
  });

  it('执行器成功时合并结果字段', async () => {
    const runner = createSuccessRunner();
    const manager = new Aria2StorageOperationManager({ runner });
    const { operationId } = manager.start({ gid: 'gid-1', mode: 'locate' });

    await flush();
    const snapshot = manager.get(operationId);
    expect(snapshot?.state).toBe('success');
    expect(snapshot?.path).toBe('C:/new/demo');
    expect(snapshot?.newGid).toBe('gid-2');
    manager.dispose();
  });

  it('执行器抛错时记录失败信息', async () => {
    const runner = jest
      .fn<Promise<BtStorageRunResult>, [BtStorageRunParams]>()
      .mockRejectedValue(new Error('磁盘写入失败'));
    const manager = new Aria2StorageOperationManager({ runner });
    const { operationId } = manager.start({ gid: 'gid-1', mode: 'move' });

    await flush();
    expect(manager.get(operationId)).toMatchObject({
      state: 'error',
      phase: 'failed',
      error: '磁盘写入失败',
    });
    manager.dispose();
  });

  it('取消运行中操作后进入取消终态', async () => {
    const runner: BtStorageRunner = (params) =>
      new Promise<BtStorageRunResult>((_resolve, reject) => {
        params.signal.addEventListener('abort', () => {
          const error = new Error('已取消');
          error.name = 'AbortError';
          reject(error);
        });
      });
    const manager = new Aria2StorageOperationManager({ runner });
    const { operationId } = manager.start({ gid: 'gid-1', mode: 'move' });

    expect(manager.cancel(operationId)).toEqual({ cancelled: true });
    expect(manager.get(operationId)?.phase).toBe('cancelling');
    expect(manager.cancel(operationId)).toEqual({ cancelled: true });

    await flush();
    expect(manager.get(operationId)).toMatchObject({
      state: 'cancelled',
      phase: 'cancelled',
    });
    manager.dispose();
  });

  it('同一任务已有运行中操作时拒绝启动', () => {
    const manager = new Aria2StorageOperationManager({
      runner: createPendingRunner(),
    });
    manager.start({ gid: 'gid-1', mode: 'move' });

    expect(() => manager.start({ gid: 'gid-1', mode: 'locate' })).toThrow(
      '任务已有存储操作进行中',
    );
    manager.dispose();
  });

  it('未知操作查询与取消返回安全结果', async () => {
    const manager = new Aria2StorageOperationManager({
      runner: createSuccessRunner(),
    });

    expect(manager.get('missing')).toBeUndefined();
    expect(manager.cancel('missing')).toEqual({ cancelled: false });

    const { operationId } = manager.start({ gid: 'gid-1', mode: 'move' });
    await flush();
    expect(manager.cancel(operationId)).toEqual({ cancelled: false });
    manager.dispose();
  });

  it('中断恢复并发调用只执行一次', async () => {
    const recoverer = jest.fn().mockResolvedValue(undefined);
    const manager = new Aria2StorageOperationManager({
      runner: createSuccessRunner(),
      recoverer,
    });

    await Promise.all([
      manager.recoverInterrupted(),
      manager.recoverInterrupted(),
    ]);
    await manager.recoverInterrupted();

    expect(recoverer).toHaveBeenCalledTimes(1);
    manager.dispose();
  });

  it('中断恢复失败只记录警告不抛出', async () => {
    const warnSpy = jest.spyOn(aria2Logger, 'warn');
    const recoverer = jest.fn().mockRejectedValue(new Error('恢复失败'));
    const manager = new Aria2StorageOperationManager({
      runner: createSuccessRunner(),
      recoverer,
    });

    await expect(manager.recoverInterrupted()).resolves.toBeUndefined();
    expect(warnSpy).toHaveBeenCalled();
    warnSpy.mockRestore();
    manager.dispose();
  });

  it('终态快照超过保留时长后自动清理', async () => {
    jest.useFakeTimers();
    try {
      const manager = new Aria2StorageOperationManager({
        runner: createSuccessRunner(),
        retentionMs: 1000,
      });
      const { operationId } = manager.start({ gid: 'gid-1', mode: 'move' });

      await jest.advanceTimersByTimeAsync(0);
      expect(manager.get(operationId)?.state).toBe('success');

      jest.advanceTimersByTime(1000);
      expect(manager.get(operationId)).toBeUndefined();
      manager.dispose();
    } finally {
      jest.useRealTimers();
    }
  });

  it('释放时取消运行中的执行器并清理快照', () => {
    let capturedSignal: AbortSignal | undefined;
    const manager = new Aria2StorageOperationManager({
      runner: createPendingRunner((signal) => {
        capturedSignal = signal;
      }),
    });
    const { operationId } = manager.start({ gid: 'gid-1', mode: 'move' });

    manager.dispose();

    expect(capturedSignal?.aborted).toBe(true);
    expect(manager.get(operationId)).toBeUndefined();
  });
});
