// info 会话空闲维护调度核心单测：阈值 / 取消 / 忙碌跳过 / 失败降级 / 配置归一

import {
  createIdleMaintenanceScheduler,
  DEFAULT_IDLE_MAINTENANCE_MS,
  MAX_IDLE_MAINTENANCE_MS,
  MIN_IDLE_MAINTENANCE_MS,
  resolveIdleMaintenanceConfig,
  type IdleMaintenanceConfig,
  type IdleMaintenanceSchedulerOptions,
} from '../sessionIdleMaintenanceCore';

// info 构建测试用调度器（默认阈值 1000ms，可覆盖任务与忙碌判定）
function buildScheduler(
  overrides: Partial<IdleMaintenanceSchedulerOptions> = {},
): ReturnType<typeof createIdleMaintenanceScheduler> {
  const config: IdleMaintenanceConfig = { enabled: true, idleMs: 1000 };
  return createIdleMaintenanceScheduler({
    config,
    runTask: () => undefined,
    ...overrides,
  });
}

// info 等待微任务队列清空（异步任务收尾）
async function flushMicrotasks(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
}

describe('会话空闲维护配置', () => {
  it('缺省配置使用默认阈值并启用', () => {
    expect(resolveIdleMaintenanceConfig(undefined)).toEqual({
      enabled: true,
      idleMs: DEFAULT_IDLE_MAINTENANCE_MS,
    });
  });

  it('阈值低于下限或高于上限时钳制', () => {
    expect(resolveIdleMaintenanceConfig({ idleMs: 1 }).idleMs).toBe(MIN_IDLE_MAINTENANCE_MS);
    expect(resolveIdleMaintenanceConfig({ idleMs: Number.MAX_SAFE_INTEGER }).idleMs).toBe(
      MAX_IDLE_MAINTENANCE_MS,
    );
  });

  it('显式关闭时保持阈值但 enabled=false', () => {
    expect(resolveIdleMaintenanceConfig({ enabled: false, idleMs: 10_000 })).toEqual({
      enabled: false,
      idleMs: 10_000,
    });
  });
});

describe('会话空闲维护调度器', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('未到空闲阈值不执行任务', async () => {
    const runTask = jest.fn();
    const scheduler = buildScheduler({ runTask });

    scheduler.markSettled();
    await jest.advanceTimersByTimeAsync(999);
    expect(runTask).not.toHaveBeenCalled();

    await jest.advanceTimersByTimeAsync(1);
    expect(runTask).toHaveBeenCalledTimes(1);
  });

  it('新活动会取消待执行任务', async () => {
    const runTask = jest.fn();
    const scheduler = buildScheduler({ runTask });

    scheduler.markSettled();
    await jest.advanceTimersByTimeAsync(500);
    scheduler.markActivity();
    await jest.advanceTimersByTimeAsync(5000);

    expect(runTask).not.toHaveBeenCalled();
  });

  it('运行中的任务在新活动到来时被中止', async () => {
    let capturedSignal: AbortSignal | undefined;
    let release: (() => void) | undefined;
    const runTask = jest.fn((context: { signal: AbortSignal }) => {
      capturedSignal = context.signal;
      return new Promise<void>((resolve) => {
        release = resolve;
      });
    });
    const scheduler = buildScheduler({ runTask });

    scheduler.markSettled();
    await jest.advanceTimersByTimeAsync(1000);
    expect(runTask).toHaveBeenCalledTimes(1);
    expect(scheduler.isRunning).toBe(true);

    scheduler.markActivity();
    expect(capturedSignal?.aborted).toBe(true);

    release?.();
    await flushMicrotasks();
    expect(scheduler.isRunning).toBe(false);
  });

  it('忙碌时跳过本轮并重新排程', async () => {
    let busy = true;
    const runTask = jest.fn();
    const scheduler = buildScheduler({ runTask, isBusy: () => busy });

    scheduler.markSettled();
    await jest.advanceTimersByTimeAsync(1000);
    expect(runTask).not.toHaveBeenCalled();

    busy = false;
    await jest.advanceTimersByTimeAsync(1000);
    expect(runTask).toHaveBeenCalledTimes(1);
  });

  it('任务失败不向外抛出且可再次调度', async () => {
    const onError = jest.fn();
    const runTask = jest
      .fn()
      .mockRejectedValueOnce(new Error('维护失败'))
      .mockResolvedValueOnce(undefined);
    const scheduler = buildScheduler({ runTask, onError });

    scheduler.markSettled();
    await jest.advanceTimersByTimeAsync(1000);
    await flushMicrotasks();
    expect(onError).toHaveBeenCalledTimes(1);
    expect(scheduler.isRunning).toBe(false);

    scheduler.markSettled();
    await jest.advanceTimersByTimeAsync(1000);
    await flushMicrotasks();
    expect(runTask).toHaveBeenCalledTimes(2);
  });

  it('onError 自身抛错也不影响主流程', async () => {
    const runTask = jest.fn().mockRejectedValue(new Error('维护失败'));
    const onError = jest.fn(() => {
      throw new Error('回调失败');
    });
    const scheduler = buildScheduler({ runTask, onError });

    scheduler.markSettled();
    await expect(jest.advanceTimersByTimeAsync(1000)).resolves.toBeUndefined();
    await flushMicrotasks();
    expect(scheduler.isRunning).toBe(false);
  });

  it('dispose 后清除计时且中止在途任务', async () => {
    let capturedSignal: AbortSignal | undefined;
    const runTask = jest.fn((context: { signal: AbortSignal }) => {
      capturedSignal = context.signal;
      return new Promise<void>(() => undefined);
    });
    const scheduler = buildScheduler({ runTask });

    scheduler.markSettled();
    await jest.advanceTimersByTimeAsync(1000);
    scheduler.dispose();

    expect(capturedSignal?.aborted).toBe(true);
    await jest.advanceTimersByTimeAsync(5000);
    expect(runTask).toHaveBeenCalledTimes(1);
  });

  it('关闭后 markSettled 不再排程', async () => {
    const runTask = jest.fn();
    const scheduler = buildScheduler({
      runTask,
      config: { enabled: false, idleMs: 1000 },
    });

    scheduler.markSettled();
    await jest.advanceTimersByTimeAsync(5000);
    expect(runTask).not.toHaveBeenCalled();
  });
});
