/**
 * 启动阶段编排单测：覆盖关键/延后分离、顺序保持与竞态。
 */
import {
  createStartupCoordinator,
  resolveStartupDeferralMode,
  type StartupTask,
} from '../startupCoordinator';

/** 构造任务参数 */
interface CreateTaskOptions {
  /** 任务名 */
  name: string;
  /** 任务阶段 */
  phase: StartupTask['phase'];
  /** 执行顺序记录数组 */
  events: string[];
  /** 可选的任务附加执行体 */
  run?: () => void | Promise<void>;
}

/** 构造记录执行顺序的任务 */
const createTask = (options: CreateTaskOptions): StartupTask => ({
  name: options.name,
  phase: options.phase,
  run: async () => {
    options.events.push(options.name);
    await options.run?.();
  },
});

describe('resolveStartupDeferralMode 启动放行模式', () => {
  it('默认返回 deferred', () => {
    expect(resolveStartupDeferralMode({})).toBe('deferred');
  });

  it('YUNA_STARTUP_STRICT=1 回退 strict', () => {
    expect(resolveStartupDeferralMode({ YUNA_STARTUP_STRICT: '1' })).toBe('strict');
  });

  it('YUNA_STARTUP_DEFER=0 回退 strict', () => {
    expect(resolveStartupDeferralMode({ YUNA_STARTUP_DEFER: '0' })).toBe('strict');
  });

  it('YUNA_STARTUP_DEFER=1 保持 deferred', () => {
    expect(resolveStartupDeferralMode({ YUNA_STARTUP_DEFER: '1' })).toBe('deferred');
  });
});

describe('createStartupCoordinator 启动顺序与竞态', () => {
  it('deferred 模式关键任务完成即放行，延后任务在其后执行', async () => {
    /** 执行顺序记录 */
    const events: string[] = [];
    const coordinator = createStartupCoordinator({
      tasks: [
        createTask({ name: 'critical-a', phase: 'critical', events }),
        createTask({ name: 'deferred-a', phase: 'deferred', events }),
        createTask({ name: 'critical-b', phase: 'critical', events }),
        createTask({ name: 'deferred-b', phase: 'deferred', events }),
      ],
      mode: 'deferred',
      onReady: () => {
        events.push('ready');
      },
    });

    await coordinator.runCritical();
    expect(events).toEqual(['critical-a', 'critical-b', 'ready']);
    expect(coordinator.isReady()).toBe(true);
    expect(coordinator.isDeferredStarted()).toBe(false);

    await coordinator.runDeferred();
    expect(events).toEqual([
      'critical-a',
      'critical-b',
      'ready',
      'deferred-a',
      'deferred-b',
    ]);
    expect(coordinator.isDeferredStarted()).toBe(true);
  });

  it('延后阶段先启动时等待关键阶段完成且不越过就绪边界', async () => {
    /** 执行顺序记录 */
    const events: string[] = [];
    const coordinator = createStartupCoordinator({
      tasks: [
        createTask({ name: 'critical-a', phase: 'critical', events }),
        createTask({ name: 'deferred-a', phase: 'deferred', events }),
      ],
      mode: 'deferred',
      onReady: () => {
        events.push('ready');
      },
    });

    /** 先调用延后阶段，模拟窗口事件早于关键任务完成 */
    const deferredPromise = coordinator.runDeferred();
    // info 关键任务已开始执行，但延后任务与就绪信号均未越过边界
    expect(events).toEqual(['critical-a']);
    expect(coordinator.isReady()).toBe(false);

    await coordinator.runCritical();
    await deferredPromise;
    expect(events).toEqual(['critical-a', 'ready', 'deferred-a']);
  });

  it('strict 模式在全部任务完成后才放行，延后阶段不再重复执行', async () => {
    /** 执行顺序记录 */
    const events: string[] = [];
    const coordinator = createStartupCoordinator({
      tasks: [
        createTask({ name: 'critical-a', phase: 'critical', events }),
        createTask({ name: 'deferred-a', phase: 'deferred', events }),
      ],
      mode: 'strict',
      onReady: () => {
        events.push('ready');
      },
    });

    await coordinator.runCritical();
    expect(events).toEqual(['critical-a', 'deferred-a', 'ready']);

    await coordinator.runDeferred();
    expect(events).toEqual(['critical-a', 'deferred-a', 'ready']);
  });

  it('延后任务失败不阻断后续任务与就绪', async () => {
    /** 执行顺序记录 */
    const events: string[] = [];
    /** 失败任务记录 */
    const failedTasks: string[] = [];
    const coordinator = createStartupCoordinator({
      tasks: [
        createTask({ name: 'critical-a', phase: 'critical', events }),
        createTask({
          name: 'deferred-fail',
          phase: 'deferred',
          events,
          run: () => {
            throw new Error('deferred failed');
          },
        }),
        createTask({ name: 'deferred-b', phase: 'deferred', events }),
      ],
      mode: 'deferred',
      onReady: () => {
        events.push('ready');
      },
      onTaskError: (task) => {
        failedTasks.push(task.name);
      },
    });

    await coordinator.runCritical();
    await coordinator.runDeferred();
    expect(events).toEqual([
      'critical-a',
      'ready',
      'deferred-fail',
      'deferred-b',
    ]);
    expect(failedTasks).toEqual(['deferred-fail']);
  });

  it('关键任务失败时不放行且不执行延后任务', async () => {
    /** 执行顺序记录 */
    const events: string[] = [];
    const coordinator = createStartupCoordinator({
      tasks: [
        createTask({
          name: 'critical-fail',
          phase: 'critical',
          events,
          run: () => {
            throw new Error('critical failed');
          },
        }),
        createTask({ name: 'deferred-a', phase: 'deferred', events }),
      ],
      mode: 'deferred',
      onReady: () => {
        events.push('ready');
      },
    });

    await expect(coordinator.runCritical()).rejects.toThrow('critical failed');
    await expect(coordinator.runDeferred()).resolves.toBeUndefined();
    expect(events).toEqual(['critical-fail']);
    expect(coordinator.isReady()).toBe(false);
    expect(coordinator.isDeferredStarted()).toBe(false);
  });

  it('窗口可见闸门未放行前延后任务不执行', async () => {
    /** 执行顺序记录 */
    const events: string[] = [];
    /** 闸门放行函数 */
    let releaseGate: () => void = () => undefined;
    /** 可见闸门 Promise */
    const gate = new Promise<void>((resolve) => {
      releaseGate = resolve;
    });
    const coordinator = createStartupCoordinator({
      tasks: [
        createTask({ name: 'critical-a', phase: 'critical', events }),
        createTask({ name: 'deferred-a', phase: 'deferred', events }),
      ],
      mode: 'deferred',
      onReady: () => {
        events.push('ready');
      },
      deferredStartGate: gate,
    });

    await coordinator.runCritical();
    const deferredPromise = coordinator.runDeferred();
    await Promise.resolve();
    expect(events).toEqual(['critical-a', 'ready']);

    releaseGate();
    await deferredPromise;
    expect(events).toEqual(['critical-a', 'ready', 'deferred-a']);
  });

  it('重复调用关键/延后阶段保持幂等', async () => {
    /** 执行次数记录 */
    const events: string[] = [];
    const coordinator = createStartupCoordinator({
      tasks: [
        createTask({ name: 'critical-a', phase: 'critical', events }),
        createTask({ name: 'deferred-a', phase: 'deferred', events }),
      ],
      mode: 'deferred',
      onReady: () => {
        events.push('ready');
      },
    });

    await Promise.all([coordinator.runCritical(), coordinator.runCritical()]);
    await Promise.all([coordinator.runDeferred(), coordinator.runDeferred()]);
    expect(events).toEqual(['critical-a', 'ready', 'deferred-a']);
  });

  it('任务之间让出事件循环，已排队的宏任务可在两个任务之间执行', async () => {
    /** 执行顺序记录 */
    const events: string[] = [];
    const coordinator = createStartupCoordinator({
      tasks: [
        createTask({ name: 'deferred-a', phase: 'deferred', events }),
        createTask({ name: 'deferred-b', phase: 'deferred', events }),
      ],
      mode: 'deferred',
      onReady: () => undefined,
    });

    await coordinator.runCritical();
    setImmediate(() => events.push('immediate'));
    await coordinator.runDeferred();
    expect(events).toEqual(['deferred-a', 'immediate', 'deferred-b']);
  });
});
