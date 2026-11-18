import { act, renderHook } from '@testing-library/react';
import {
  useBatchPauseTask,
  useBatchReAddTask,
  useBatchRemoveTask,
  useBatchResumeTask,
  useBatchStopSeeding,
  useForcePauseTask,
  useMoveTasks,
  useOpenTaskFile,
  usePauseTask,
  useReAddTask,
  useRemoveTask,
  useRestartTask,
  useResumeTask,
  useStopSeeding,
} from '../../../../../../apis/aria2/task';
import {
  useCheckTaskFileExists,
  useGetTaskMagnet,
  useGetTaskRequestPrefill,
  useRemoveTaskResult,
} from '../../../../../../apis/aria2/query';
import { useBatchDeleteFiles } from '../../../../../../apis/aria2/downloader';
import { t } from '../../../../i18n';
import { useTaskActions } from '../useTaskActions';

jest.mock('../../../../../../apis/aria2/task', () => ({
  usePauseTask: jest.fn(),
  useResumeTask: jest.fn(),
  useRestartTask: jest.fn(),
  useRemoveTask: jest.fn(),
  useForcePauseTask: jest.fn(),
  useReAddTask: jest.fn(),
  useStopSeeding: jest.fn(),
  useBatchPauseTask: jest.fn(),
  useBatchResumeTask: jest.fn(),
  useBatchRemoveTask: jest.fn(),
  useBatchReAddTask: jest.fn(),
  useBatchStopSeeding: jest.fn(),
  useMoveTasks: jest.fn(),
  useOpenTaskFile: jest.fn(),
}));

jest.mock('../../../../../../apis/aria2/query', () => ({
  useRemoveTaskResult: jest.fn(),
  useCheckTaskFileExists: jest.fn(),
  useGetTaskMagnet: jest.fn(),
  useGetTaskRequestPrefill: jest.fn(),
}));

jest.mock('../../../../../../apis/aria2/downloader', () => ({
  useBatchDeleteFiles: jest.fn(),
}));

/** 单项暂停请求 */
const pauseFetch = jest.fn();
/** 单项恢复请求 */
const resumeFetch = jest.fn();
/** 单项重试请求 */
const restartFetch = jest.fn();
/** 移除任务请求 */
const removeFetch = jest.fn();
/** 移除任务结果请求 */
const removeResultFetch = jest.fn();
/** 强制暂停请求 */
const forcePauseFetch = jest.fn();
/** 重新添加请求 */
const reAddFetch = jest.fn();
/** 停止做种请求 */
const stopSeedingFetch = jest.fn();
/** 批量暂停请求 */
const batchPauseFetch = jest.fn();
/** 批量恢复请求 */
const batchResumeFetch = jest.fn();
/** 批量移除请求 */
const batchRemoveFetch = jest.fn();
/** 批量重新添加请求 */
const batchReAddFetch = jest.fn();
/** 批量停止做种请求 */
const batchStopSeedingFetch = jest.fn();
/** 队列移动请求 */
const moveFetch = jest.fn();
/** 文件存在检查请求 */
const checkExistsFetch = jest.fn();
/** 磁力链接请求 */
const magnetFetch = jest.fn();
/** 重试预填请求 */
const prefillFetch = jest.fn();
/** 打开文件请求 */
const openFileFetch = jest.fn();
/** 批量删除文件请求 */
const batchDeleteFetch = jest.fn();

/**
 * 配置 hook 返回元组
 * @param mock hook mock
 * @param fetch 请求方法
 */
const useTuple = (mock: jest.Mock, fetch: jest.Mock) => {
  mock.mockReturnValue([{}, fetch]);
};

beforeEach(() => {
  jest.clearAllMocks();
  useTuple(usePauseTask as jest.Mock, pauseFetch);
  useTuple(useResumeTask as jest.Mock, resumeFetch);
  useTuple(useRestartTask as jest.Mock, restartFetch);
  useTuple(useRemoveTask as jest.Mock, removeFetch);
  useTuple(useRemoveTaskResult as jest.Mock, removeResultFetch);
  useTuple(useForcePauseTask as jest.Mock, forcePauseFetch);
  useTuple(useReAddTask as jest.Mock, reAddFetch);
  useTuple(useStopSeeding as jest.Mock, stopSeedingFetch);
  useTuple(useBatchPauseTask as jest.Mock, batchPauseFetch);
  useTuple(useBatchResumeTask as jest.Mock, batchResumeFetch);
  useTuple(useBatchRemoveTask as jest.Mock, batchRemoveFetch);
  useTuple(useBatchReAddTask as jest.Mock, batchReAddFetch);
  useTuple(useBatchStopSeeding as jest.Mock, batchStopSeedingFetch);
  useTuple(useMoveTasks as jest.Mock, moveFetch);
  useTuple(useCheckTaskFileExists as jest.Mock, checkExistsFetch);
  useTuple(useGetTaskMagnet as jest.Mock, magnetFetch);
  useTuple(useGetTaskRequestPrefill as jest.Mock, prefillFetch);
  useTuple(useOpenTaskFile as jest.Mock, openFileFetch);
  useTuple(useBatchDeleteFiles as jest.Mock, batchDeleteFetch);
  pauseFetch.mockResolvedValue({ data: undefined });
  resumeFetch.mockResolvedValue({ data: undefined });
  restartFetch.mockResolvedValue({ data: undefined });
  removeFetch.mockResolvedValue({ data: undefined });
  removeResultFetch.mockResolvedValue({ data: undefined });
  forcePauseFetch.mockResolvedValue({ data: undefined });
  reAddFetch.mockResolvedValue({ data: {} });
  stopSeedingFetch.mockResolvedValue({ data: undefined });
  batchReAddFetch.mockResolvedValue({ data: { results: [] } });
  batchStopSeedingFetch.mockResolvedValue({ data: { results: [] } });
  moveFetch.mockResolvedValue({ data: { results: [] } });
  batchDeleteFetch.mockResolvedValue({
    data: { failedCount: 0, results: [{ success: true }] },
  });
});

describe('useTaskActions', () => {
  it('请求期间标记处理中并在完成后清理', async () => {
    let resolvePause: (value: unknown) => void = () => undefined;
    pauseFetch.mockImplementation(
      () => new Promise((resolve) => {
        resolvePause = resolve;
      }),
    );
    const { result } = renderHook(() => useTaskActions());

    let pending: Promise<void> = Promise.resolve();
    act(() => {
      pending = result.current.pauseTask('gid-1');
    });
    expect(result.current.pendingIds).toEqual(['gid-1']);

    await act(async () => {
      resolvePause({ data: undefined });
      await pending;
    });
    expect(result.current.pendingIds).toEqual([]);
    expect(pauseFetch).toHaveBeenCalledWith({ data: { gid: 'gid-1' } });
  });

  it('单项操作失败时仍清理处理中状态', async () => {
    pauseFetch.mockRejectedValue(new Error('engine offline'));
    const { result } = renderHook(() => useTaskActions());

    await act(async () => {
      await expect(result.current.pauseTask('gid-1')).rejects.toThrow(
        'engine offline',
      );
    });

    expect(result.current.pendingIds).toEqual([]);
  });

  it('已结束任务清理结果，进行中任务直接移除', async () => {
    const { result } = renderHook(() => useTaskActions());

    await act(async () => {
      await result.current.removeTask('gid-done', 'complete');
      await result.current.removeTask('gid-active', 'active');
    });

    expect(removeResultFetch).toHaveBeenCalledWith({ data: { gid: 'gid-done' } });
    expect(removeFetch).toHaveBeenCalledWith({ data: { gid: 'gid-active' } });
    expect(result.current.pendingIds).toEqual([]);
  });

  it('带参数重试透传覆盖配置', async () => {
    const { result } = renderHook(() => useTaskActions());

    await act(async () => {
      await result.current.retryTaskWithParams('gid-1', { dir: 'D:/new' });
    });

    expect(reAddFetch).toHaveBeenCalledWith({
      data: { gid: 'gid-1', mode: 'retry', overrides: { dir: 'D:/new' } },
    });
  });

  it('批量重新添加去重后按模式下发', async () => {
    const { result } = renderHook(() => useTaskActions());

    await act(async () => {
      await result.current.retryTasks(['gid-1', 'gid-1', 'gid-2']);
      await result.current.redownloadTasks(['gid-3'], true);
      await result.current.reseedTasks(['gid-4']);
    });

    expect(batchReAddFetch).toHaveBeenNthCalledWith(1, {
      data: { gids: ['gid-1', 'gid-2'], mode: 'retry', overwrite: false },
    });
    expect(batchReAddFetch).toHaveBeenNthCalledWith(2, {
      data: { gids: ['gid-3'], mode: 'redownload', overwrite: true },
    });
    expect(batchReAddFetch).toHaveBeenNthCalledWith(3, {
      data: { gids: ['gid-4'], mode: 'reseed', overwrite: false },
    });
  });

  it('批量停止做种与移动队列去重后下发', async () => {
    const { result } = renderHook(() => useTaskActions());

    await act(async () => {
      await result.current.stopSeedingTasks(['gid-1', 'gid-1']);
      await result.current.moveTasks(['gid-2', 'gid-2', 'gid-3'], 'down');
    });

    expect(batchStopSeedingFetch).toHaveBeenCalledWith({
      data: { gids: ['gid-1'] },
    });
    expect(moveFetch).toHaveBeenCalledWith({
      data: { gids: ['gid-2', 'gid-3'], direction: 'down' },
    });
  });

  it('查询类操作返回响应数据', async () => {
    checkExistsFetch.mockResolvedValue({ data: { exists: true, size: 10 } });
    magnetFetch.mockResolvedValue({ data: { magnetUri: 'magnet:?xt=1' } });
    prefillFetch.mockResolvedValue({ data: { uri: 'https://example.com' } });
    openFileFetch.mockResolvedValue({ data: { ok: true } });
    const { result } = renderHook(() => useTaskActions());

    let exists: unknown;
    let magnet: unknown;
    let prefill: unknown;
    let opened: unknown;
    await act(async () => {
      exists = await result.current.checkRedownloadTarget('gid-1');
      magnet = await result.current.fetchTaskMagnet('gid-1');
      prefill = await result.current.fetchTaskPrefill('gid-1');
      opened = await result.current.openTaskFile('gid-1');
    });

    expect(exists).toEqual({ exists: true, size: 10 });
    expect(magnet).toEqual({ magnetUri: 'magnet:?xt=1' });
    expect(prefill).toEqual({ uri: 'https://example.com' });
    expect(opened).toEqual({ ok: true });
  });

  it('批量删除存在失败项时抛出首个错误并清理状态', async () => {
    batchDeleteFetch.mockResolvedValue({
      data: {
        failedCount: 1,
        results: [
          { success: true },
          { success: false, error: 'disk full' },
          { success: false, error: 'locked' },
        ],
      },
    });
    const { result } = renderHook(() => useTaskActions());

    await act(async () => {
      await expect(
        result.current.deleteTasks(['gid-1', 'gid-2'], true),
      ).rejects.toThrow('disk full');
    });

    expect(batchDeleteFetch).toHaveBeenCalledWith({
      data: { gids: ['gid-1', 'gid-2'], deleteFiles: true },
    });
    expect(result.current.pendingIds).toEqual([]);
  });

  it('批量删除全部成功时返回结果', async () => {
    const response = {
      data: { failedCount: 0, results: [{ success: true }] },
    };
    batchDeleteFetch.mockResolvedValue(response);
    const { result } = renderHook(() => useTaskActions());

    let resultValue: unknown;
    await act(async () => {
      resultValue = await result.current.deleteTasks(['gid-1'], false);
    });

    expect(resultValue).toEqual(response.data);
    expect(result.current.pendingIds).toEqual([]);
  });

  it('强制暂停失败时清理处理中状态', async () => {
    forcePauseFetch.mockRejectedValue(new Error('force failed'));
    const { result } = renderHook(() => useTaskActions());

    await act(async () => {
      await expect(result.current.forcePauseTask('gid-1')).rejects.toThrow(
        'force failed',
      );
    });

    expect(forcePauseFetch).toHaveBeenCalledWith({ data: { gid: 'gid-1' } });
    expect(result.current.pendingIds).toEqual([]);
  });

  it('恢复与重试失败时清理处理中状态', async () => {
    resumeFetch.mockRejectedValue(new Error('resume failed'));
    restartFetch.mockRejectedValue(new Error('restart failed'));
    const { result } = renderHook(() => useTaskActions());

    await act(async () => {
      await expect(result.current.resumeTask('gid-1')).rejects.toThrow(
        'resume failed',
      );
      await expect(result.current.restartTask('gid-2')).rejects.toThrow(
        'restart failed',
      );
    });

    expect(resumeFetch).toHaveBeenCalledWith({ data: { gid: 'gid-1' } });
    expect(restartFetch).toHaveBeenCalledWith({ data: { gid: 'gid-2' } });
    expect(result.current.pendingIds).toEqual([]);
  });

  it('重新下载与重新做种失败时清理处理中状态', async () => {
    reAddFetch
      .mockRejectedValueOnce(new Error('redownload failed'))
      .mockRejectedValueOnce(new Error('reseed failed'));
    const { result } = renderHook(() => useTaskActions());

    await act(async () => {
      await expect(result.current.redownloadTask('gid-1')).rejects.toThrow(
        'redownload failed',
      );
      await expect(result.current.reseedTask('gid-2')).rejects.toThrow(
        'reseed failed',
      );
    });

    expect(reAddFetch).toHaveBeenNthCalledWith(1, {
      data: { gid: 'gid-1', mode: 'redownload', overwrite: false },
    });
    expect(reAddFetch).toHaveBeenNthCalledWith(2, {
      data: { gid: 'gid-2', mode: 'reseed' },
    });
    expect(result.current.pendingIds).toEqual([]);
  });

  it('停止做种与打开文件失败时清理处理中状态', async () => {
    stopSeedingFetch.mockRejectedValue(new Error('stop seeding failed'));
    openFileFetch.mockRejectedValue(new Error('open file failed'));
    const { result } = renderHook(() => useTaskActions());

    await act(async () => {
      await expect(result.current.stopSeedingTask('gid-1')).rejects.toThrow(
        'stop seeding failed',
      );
      await expect(result.current.openTaskFile('gid-2')).rejects.toThrow(
        'open file failed',
      );
    });

    expect(stopSeedingFetch).toHaveBeenCalledWith({ data: { gid: 'gid-1' } });
    expect(openFileFetch).toHaveBeenCalledWith({ data: { gid: 'gid-2' } });
    expect(result.current.pendingIds).toEqual([]);
  });

  it('批量删除缺少具体错误时使用兜底文案', async () => {
    batchDeleteFetch.mockResolvedValue({
      data: { failedCount: 1, results: [{ success: false }] },
    });
    const { result } = renderHook(() => useTaskActions());

    await act(async () => {
      await expect(
        result.current.deleteTasks(['gid-1'], false),
      ).rejects.toThrow(t('Some task operations failed'));
    });

    expect(result.current.pendingIds).toEqual([]);
  });

  it('移除已结束任务失败时清理处理中状态', async () => {
    removeResultFetch.mockRejectedValue(new Error('remove result failed'));
    const { result } = renderHook(() => useTaskActions());

    await act(async () => {
      await expect(result.current.removeTask('gid-done', 'error')).rejects.toThrow(
        'remove result failed',
      );
    });

    expect(removeResultFetch).toHaveBeenCalledWith({ data: { gid: 'gid-done' } });
    expect(result.current.pendingIds).toEqual([]);
  });

  it('查询类操作失败时清理处理中状态', async () => {
    checkExistsFetch.mockRejectedValue(new Error('check failed'));
    magnetFetch.mockRejectedValue(new Error('magnet failed'));
    prefillFetch.mockRejectedValue(new Error('prefill failed'));
    const { result } = renderHook(() => useTaskActions());

    await act(async () => {
      await expect(result.current.checkRedownloadTarget('gid-1')).rejects.toThrow(
        'check failed',
      );
      await expect(result.current.fetchTaskMagnet('gid-2')).rejects.toThrow(
        'magnet failed',
      );
      await expect(result.current.fetchTaskPrefill('gid-3')).rejects.toThrow(
        'prefill failed',
      );
    });

    expect(result.current.pendingIds).toEqual([]);
  });

  it('批量暂停与恢复失败时清理处理中状态', async () => {
    batchPauseFetch.mockRejectedValue(new Error('batch pause failed'));
    batchResumeFetch.mockRejectedValue(new Error('batch resume failed'));
    const { result } = renderHook(() => useTaskActions());

    await act(async () => {
      await expect(
        result.current.pauseTasks(['gid-1', 'gid-2']),
      ).rejects.toThrow('batch pause failed');
      await expect(
        result.current.resumeTasks(['gid-3']),
      ).rejects.toThrow('batch resume failed');
    });

    expect(batchPauseFetch).toHaveBeenCalledWith({
      data: { gids: ['gid-1', 'gid-2'] },
    });
    expect(batchResumeFetch).toHaveBeenCalledWith({ data: { gids: ['gid-3'] } });
    expect(result.current.pendingIds).toEqual([]);
  });

  it('批量移除、重试、停止做种与移动失败时清理处理中状态', async () => {
    batchRemoveFetch.mockRejectedValue(new Error('batch remove failed'));
    batchReAddFetch.mockRejectedValue(new Error('batch retry failed'));
    batchStopSeedingFetch.mockRejectedValue(new Error('batch stop failed'));
    moveFetch.mockRejectedValue(new Error('move failed'));
    const { result } = renderHook(() => useTaskActions());

    await act(async () => {
      await expect(result.current.removeTasks(['gid-1'])).rejects.toThrow(
        'batch remove failed',
      );
      await expect(result.current.retryTasks(['gid-2'])).rejects.toThrow(
        'batch retry failed',
      );
      await expect(result.current.stopSeedingTasks(['gid-3'])).rejects.toThrow(
        'batch stop failed',
      );
      await expect(result.current.moveTasks(['gid-4'], 'up')).rejects.toThrow(
        'move failed',
      );
    });

    expect(result.current.pendingIds).toEqual([]);
  });

  it('批量操作请求期间保留处理中集合', async () => {
    let resolveBatch: (value: unknown) => void = () => undefined;
    batchRemoveFetch.mockImplementation(
      () => new Promise((resolve) => {
        resolveBatch = resolve;
      }),
    );
    const { result } = renderHook(() => useTaskActions());

    let pending: Promise<void> = Promise.resolve();
    act(() => {
      pending = result.current.removeTasks(['gid-1', 'gid-2']);
    });
    expect(result.current.pendingIds).toEqual(['gid-1', 'gid-2']);

    await act(async () => {
      resolveBatch({ data: undefined });
      await pending;
    });
    expect(result.current.pendingIds).toEqual([]);
  });
});
