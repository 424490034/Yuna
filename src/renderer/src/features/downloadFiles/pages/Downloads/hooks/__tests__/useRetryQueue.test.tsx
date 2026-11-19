import { act, renderHook } from '@testing-library/react';
import { useRetryQueue } from '../useRetryQueue';
import type { DownloadTaskView } from '../../types';

/** 当前时间 */
let now = 1_000;

/**
 * 构造失败任务
 * @param overrides 覆盖字段
 * @returns 任务视图
 */
const createErrorTask = (
  overrides: Partial<DownloadTaskView> = {},
): DownloadTaskView => ({
  id: 'gid-1',
  name: 'demo.zip',
  type: 'http',
  status: 'error',
  tone: 'error',
  statusText: '错误',
  totalBytes: 1000,
  completedBytes: 0,
  downloadSpeed: 0,
  uploadSpeed: 0,
  connections: 0,
  etaSeconds: null,
  dir: 'C:/downloads',
  createdAt: 0,
  finishedAt: 0,
  errorMessage: 'connection reset',
  errorDiagnosis: {
    category: 'network',
    retryable: true,
    title: '网络错误',
    reason: '连接被重置',
    suggestion: '稍后重试',
    technicalDetail: '',
    httpStatus: null,
    aria2ErrorCode: 6,
  },
  isBitTorrent: false,
  uris: ['https://example.com/demo.zip'],
  isSeeding: false,
  ...overrides,
});

/**
 * 推进调度时间
 * @param steps 推进的调度次数
 */
const advance = async (steps: number) => {
  for (let index = 0; index < steps; index += 1) {
    await act(async () => {
      now += 1_000;
      jest.advanceTimersByTime(1_000);
      await Promise.resolve();
      await Promise.resolve();
    });
  }
};

/**
 * 渲染重试队列
 * @param tasks 任务列表
 * @param retryTask 重试方法
 * @returns 渲染结果
 */
const renderQueue = (
  tasks: DownloadTaskView[],
  retryTask: (gid: string) => Promise<void>,
) =>
  renderHook(() =>
    useRetryQueue({
      tasks,
      retryTask,
      baseDelayMs: 1_000,
      maxDelayMs: 60_000,
      maxAttempts: 3,
      now: () => now,
    }),
  );

describe('useRetryQueue', () => {
  beforeEach(() => {
    now = 1_000;
    window.localStorage.clear();
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('失败任务入队并按退避、最大次数自动重试', async () => {
    const retryTask = jest.fn<Promise<void>, [string]>(async () => undefined);
    const { result } = renderQueue([createErrorTask()], retryTask);

    expect(result.current.entries).toHaveLength(1);
    expect(result.current.entries[0].nextAttemptAt).toBe(2_000);
    expect(result.current.pendingCount).toBe(1);

    await advance(1);
    expect(retryTask).toHaveBeenCalledTimes(1);
    expect(retryTask).toHaveBeenCalledWith('gid-1');
    expect(result.current.entries[0].attempts).toBe(1);
    expect(result.current.entries[0].nextAttemptAt).toBe(4_000);

    await advance(2);
    expect(retryTask).toHaveBeenCalledTimes(2);
    expect(result.current.entries[0].attempts).toBe(2);
    expect(result.current.entries[0].nextAttemptAt).toBe(8_000);

    await advance(4);
    expect(retryTask).toHaveBeenCalledTimes(3);
    expect(result.current.entries[0].attempts).toBe(3);
    expect(result.current.entries[0].exhausted).toBe(true);
    expect(result.current.exhaustedCount).toBe(1);

    await advance(10);
    expect(retryTask).toHaveBeenCalledTimes(3);
  });

  it('重试生成新 GID 后保留次数并继续调度', async () => {
    const retryTask = jest.fn<Promise<void>, [string]>(async () => undefined);
    const { result, rerender } = renderHook(
      ({ tasks }: { tasks: DownloadTaskView[] }) =>
        useRetryQueue({
          tasks,
          retryTask,
          baseDelayMs: 1_000,
          maxDelayMs: 60_000,
          maxAttempts: 3,
          now: () => now,
        }),
      { initialProps: { tasks: [createErrorTask({ id: 'gid-1' })] } },
    );

    await advance(1);
    expect(retryTask).toHaveBeenCalledWith('gid-1');
    expect(result.current.entries[0].attempts).toBe(1);

    rerender({ tasks: [createErrorTask({ id: 'gid-2' })] });
    expect(result.current.entries[0].gid).toBe('gid-2');
    expect(result.current.entries[0].attempts).toBe(1);

    await advance(2);
    expect(retryTask).toHaveBeenCalledWith('gid-2');
    expect(result.current.entries[0].attempts).toBe(2);

    await advance(4);
    expect(retryTask).toHaveBeenCalledTimes(3);
    expect(result.current.entries[0].exhausted).toBe(true);

    await advance(10);
    expect(retryTask).toHaveBeenCalledTimes(3);
  });

  it('暂停后不再触发，恢复后继续调度', async () => {
    const retryTask = jest.fn<Promise<void>, [string]>(async () => undefined);
    const { result } = renderQueue([createErrorTask()], retryTask);

    act(() => result.current.pause());
    expect(result.current.paused).toBe(true);

    await advance(3);
    expect(retryTask).not.toHaveBeenCalled();

    act(() => result.current.resume());
    expect(result.current.paused).toBe(false);

    await advance(2);
    expect(retryTask).toHaveBeenCalledTimes(1);
  });

  it('重新挂载后从持久化队列恢复并继续退避', async () => {
    const retryTask = jest.fn<Promise<void>, [string]>(async () => undefined);
    const first = renderQueue([createErrorTask()], retryTask);

    await advance(1);
    expect(first.result.current.entries[0].attempts).toBe(1);
    first.unmount();

    now = 4_000;
    const nextRetry = jest.fn<Promise<void>, [string]>(async () => undefined);
    const second = renderQueue([createErrorTask()], nextRetry);

    expect(second.result.current.entries[0].attempts).toBe(1);

    await advance(1);
    expect(nextRetry).toHaveBeenCalledWith('gid-1');
    expect(second.result.current.entries[0].attempts).toBe(2);
  });

  it('清空队列后持久化条目一并移除', () => {
    const retryTask = jest.fn<Promise<void>, [string]>(async () => undefined);
    const first = renderQueue([createErrorTask()], retryTask);

    act(() => first.result.current.clear());
    expect(first.result.current.entries).toHaveLength(0);
    first.unmount();

    const second = renderQueue([], retryTask);
    expect(second.result.current.entries).toHaveLength(0);
  });

  it('不可自动重试的错误不入队', () => {
    const retryTask = jest.fn<Promise<void>, [string]>(async () => undefined);
    const task = createErrorTask({
      errorDiagnosis: {
        category: 'auth',
        retryable: false,
        title: '认证失败',
        reason: '需要凭证',
        suggestion: '更新凭证',
        technicalDetail: '',
        httpStatus: 403,
        aria2ErrorCode: 1,
      },
    });
    const { result } = renderQueue([task], retryTask);

    expect(result.current.entries).toHaveLength(0);
  });
});
