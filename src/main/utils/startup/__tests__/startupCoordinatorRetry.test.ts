/**
 * 启动编排重试、取消与状态观测单测。
 * 覆盖延后任务失败重试、重试耗尽、关闭取消与状态流转。
 */
import {
  createStartupCoordinator,
  type StartupTask,
  type StartupTaskState,
} from '../startupCoordinator';

/** 构造任务参数 */
interface CreateTaskOptions {
  /** 任务名 */
  name: string;
  /** 任务阶段 */
  phase: StartupTask['phase'];
  /** 执行顺序记录数组 */
  events: string[];
  /** 任务执行体 */
  run: StartupTask['run'];
  /** 重试策略 */
  retry?: StartupTask['retry'];
}

/** 构造记录执行顺序的任务 */
const createTask = (options: CreateTaskOptions): StartupTask => ({
  name: options.name,
  phase: options.phase,
  run: options.run,
  retry: options.retry,
});

describe('createStartupCoordinator 失败重试', () => {
  it('延后任务首次失败后按策略重试，成功后不再重复执行', async () => {
    /** 执行顺序记录 */
    const events: string[] = [];
    /** 调用次数记录 */
    let calls = 0;
    const coordinator = createStartupCoordinator({
      tasks: [
        createTask({
          name: 'deferred-flaky',
          phase: 'deferred',
          events,
          retry: { maxAttempts: 2, delayMs: 0 },
          run: async () => {
            calls += 1;
            events.push(`flaky-${calls}`);
            if (calls === 1) {
              throw new Error('first attempt failed');
            }
          },
        }),
        createTask({
          name: 'deferred-next',
          phase: 'deferred',
          events,
          run: async () => {
            events.push('next');
          },
        }),
      ],
      mode: 'deferred',
      onReady: () => {
        events.push('ready');
      },
    });

    await coordinator.runCritical();
    await coordinator.runDeferred();
    expect(events).toEqual(['ready', 'flaky-1', 'flaky-2', 'next']);

    // info 延后阶段重复调用不得再次执行，且成功任务仅执行一次
    await coordinator.runDeferred();
    expect(calls).toBe(2);
    const states = coordinator.getTaskStates();
    const flakyState = states.find((state) => state.name === 'deferred-flaky');
    expect(flakyState?.status).toBe('succeeded');
    expect(flakyState?.attempts).toBe(2);
  });

  it('延后任务重试耗尽后记录失败并继续后续任务', async () => {
    /** 执行顺序记录 */
    const events: string[] = [];
    /** 失败任务记录 */
    const failed: string[] = [];
    /** 调用次数记录 */
    let calls = 0;
    const coordinator = createStartupCoordinator({
      tasks: [
        createTask({
          name: 'deferred-broken',
          phase: 'deferred',
          events,
          retry: { maxAttempts: 3, delayMs: 0 },
          run: async () => {
            calls += 1;
            events.push(`broken-${calls}`);
            throw new Error('always fail');
          },
        }),
        createTask({
          name: 'deferred-after',
          phase: 'deferred',
          events,
          run: async () => {
            events.push('after');
          },
        }),
      ],
      mode: 'deferred',
      onReady: () => {
        events.push('ready');
      },
      onTaskError: (task) => {
        failed.push(task.name);
      },
    });

    await coordinator.runCritical();
    await coordinator.runDeferred();
    expect(calls).toBe(3);
    expect(events).toEqual(['ready', 'broken-1', 'broken-2', 'broken-3', 'after']);
    expect(failed).toEqual(['deferred-broken']);

    const state = coordinator
      .getTaskStates()
      .find((item) => item.name === 'deferred-broken');
    expect(state?.status).toBe('failed');
    expect(state?.attempts).toBe(3);
  });
});

describe('createStartupCoordinator 关闭取消', () => {
  it('取消后未执行的延后任务被跳过且不触发错误回调', async () => {
    /** 执行顺序记录 */
    const events: string[] = [];
    /** 失败任务记录 */
    const failed: string[] = [];
    const coordinator = createStartupCoordinator({
      tasks: [
        createTask({
          name: 'deferred-skip',
          phase: 'deferred',
          events,
          run: async () => {
            events.push('skip');
          },
        }),
      ],
      mode: 'deferred',
      onReady: () => {
        events.push('ready');
      },
      onTaskError: (task) => {
        failed.push(task.name);
      },
    });

    await coordinator.runCritical();
    coordinator.cancel();
    expect(coordinator.isCancelled()).toBe(true);
    await coordinator.runDeferred();
    expect(events).toEqual(['ready']);
    expect(failed).toEqual([]);
    expect(
      coordinator.getTaskStates().find((item) => item.name === 'deferred-skip')
        ?.status,
    ).toBe('skipped');
  });

  it('取消发生在重试等待期间时立即停止重试', async () => {
    jest.useFakeTimers();
    try {
      /** 执行顺序记录 */
      const events: string[] = [];
      /** 调用次数记录 */
      let calls = 0;
      const coordinator = createStartupCoordinator({
        tasks: [
          createTask({
            name: 'deferred-retry',
            phase: 'deferred',
            events,
            retry: { maxAttempts: 5, delayMs: 10_000 },
            run: async () => {
              calls += 1;
              events.push(`retry-${calls}`);
              throw new Error('fail once');
            },
          }),
        ],
        mode: 'deferred',
        onReady: () => {
          events.push('ready');
        },
      });

      await coordinator.runCritical();
      const deferredPromise = coordinator.runDeferred();
      // info 让首次尝试失败并进入重试等待
      await Promise.resolve();
      await Promise.resolve();
      expect(calls).toBe(1);

      coordinator.cancel();
      await jest.runOnlyPendingTimersAsync();
      await deferredPromise;
      expect(calls).toBe(1);
      expect(
        coordinator.getTaskStates().find((item) => item.name === 'deferred-retry')
          ?.status,
      ).toBe('skipped');
    } finally {
      jest.useRealTimers();
    }
  });
});

describe('createStartupCoordinator 状态观测', () => {
  it('关键与延后任务状态按 pending→running→succeeded 流转', async () => {
    /** 状态快照记录 */
    const snapshots: StartupTaskState[] = [];
    const coordinator = createStartupCoordinator({
      tasks: [
        createTask({
          name: 'critical-observe',
          phase: 'critical',
          events: [],
          run: async () => undefined,
        }),
        createTask({
          name: 'deferred-observe',
          phase: 'deferred',
          events: [],
          run: async () => undefined,
        }),
      ],
      mode: 'deferred',
      onReady: () => undefined,
      onTaskStatusChange: (state) => {
        snapshots.push({ ...state });
      },
    });

    await coordinator.runCritical();
    await coordinator.runDeferred();
    const criticalStatuses = snapshots
      .filter((state) => state.name === 'critical-observe')
      .map((state) => state.status);
    const deferredStatuses = snapshots
      .filter((state) => state.name === 'deferred-observe')
      .map((state) => state.status);
    expect(criticalStatuses[0]).toBe('pending');
    expect(criticalStatuses).toContain('running');
    expect(criticalStatuses[criticalStatuses.length - 1]).toBe('succeeded');
    expect(deferredStatuses[0]).toBe('pending');
    expect(deferredStatuses).toContain('running');
    expect(deferredStatuses[deferredStatuses.length - 1]).toBe('succeeded');
    expect(coordinator.getTaskStates()).toHaveLength(2);
  });
});
