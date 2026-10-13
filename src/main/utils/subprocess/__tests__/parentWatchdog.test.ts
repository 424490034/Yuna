import {
  PARENT_WATCHDOG_POLL_MS,
  shouldSelfTerminate,
  createProcessLivenessProbe,
  startParentWatchdog,
  type ParentLivenessProbe,
} from '../parentWatchdog';

/** 可控探测面（测试替身） */
function makeProbe(state: { ppid: number; alive: boolean }): ParentLivenessProbe {
  return {
    currentPpid: () => state.ppid,
    isParentAlive: () => state.alive,
  };
}

/** 手动驱动的定时器替身 */
function makeFakeTimers() {
  const handlers: Array<() => void> = [];
  const cleared: unknown[] = [];
  return {
    setIntervalFn: ((handler: () => void) => {
      handlers.push(handler);
      return { id: handlers.length } as unknown as ReturnType<typeof setInterval>;
    }) as (handler: () => void, timeout: number) => ReturnType<typeof setInterval>,
    clearIntervalFn: ((handle: unknown) => {
      cleared.push(handle);
    }) as (handle: ReturnType<typeof setInterval>) => void,
    tickAll: (): void => {
      for (const handler of [...handlers]) {
        handler();
      }
    },
    handlers,
    cleared,
  };
}

describe('parentWatchdog', () => {
  describe('shouldSelfTerminate', () => {
    it('父进程存活且未 reparent → 不自退', () => {
      const probe = makeProbe({ ppid: 1000, alive: true });
      expect(shouldSelfTerminate(1000, 1000, probe)).toBe(false);
    });

    it('ppid 变化（被 reparent）→ 自退', () => {
      const probe = makeProbe({ ppid: 1, alive: true });
      expect(shouldSelfTerminate(1000, 1000, probe)).toBe(true);
    });

    it('父进程已不存活 → 自退', () => {
      const probe = makeProbe({ ppid: 1000, alive: false });
      expect(shouldSelfTerminate(1000, 1000, probe)).toBe(true);
    });
  });

  describe('createProcessLivenessProbe', () => {
    it('EPERM 视为存活，其余错误视为已退出', () => {
      const probe = createProcessLivenessProbe();
      const killSpy = jest.spyOn(process, 'kill');
      killSpy.mockImplementationOnce(() => true);
      expect(probe.isParentAlive(1)).toBe(true);

      const eperm = Object.assign(new Error('eperm'), { code: 'EPERM' });
      killSpy.mockImplementationOnce(() => {
        throw eperm;
      });
      expect(probe.isParentAlive(1)).toBe(true);

      const esrch = Object.assign(new Error('esrch'), { code: 'ESRCH' });
      killSpy.mockImplementationOnce(() => {
        throw esrch;
      });
      expect(probe.isParentAlive(1)).toBe(false);
      killSpy.mockRestore();
    });
  });

  describe('startParentWatchdog', () => {
    it('父进程保活时 onDead 不被调用', () => {
      const probe = makeProbe({ ppid: 42, alive: true });
      const onDead = jest.fn();
      const timers = makeFakeTimers();
      const handle = startParentWatchdog({
        parentPid: 42,
        probe,
        onDead,
        setIntervalFn: timers.setIntervalFn,
        clearIntervalFn: timers.clearIntervalFn,
      });
      timers.tickAll();
      timers.tickAll();
      expect(onDead).not.toHaveBeenCalled();
      handle.stop();
    });

    it('父进程在启动前已死 → 首次探测即自退', () => {
      const probe = makeProbe({ ppid: 42, alive: false });
      const onDead = jest.fn();
      const timers = makeFakeTimers();
      const handle = startParentWatchdog({
        parentPid: 42,
        probe,
        onDead,
        setIntervalFn: timers.setIntervalFn,
        clearIntervalFn: timers.clearIntervalFn,
      });
      expect(onDead).toHaveBeenCalledTimes(1);
      expect(timers.cleared).toHaveLength(1);
      handle.stop();
    });

    it('运行中父进程死亡 → 周期探测触发自退且只触发一次', () => {
      const state = { ppid: 42, alive: true };
      const probe = makeProbe(state);
      const onDead = jest.fn();
      const timers = makeFakeTimers();
      startParentWatchdog({
        parentPid: 42,
        probe,
        onDead,
        setIntervalFn: timers.setIntervalFn,
        clearIntervalFn: timers.clearIntervalFn,
      });
      expect(onDead).not.toHaveBeenCalled();
      state.alive = false;
      timers.tickAll();
      timers.tickAll();
      expect(onDead).toHaveBeenCalledTimes(1);
    });

    it('stop() 后不再触发自退且清理定时器', () => {
      const state = { ppid: 42, alive: true };
      const probe = makeProbe(state);
      const onDead = jest.fn();
      const timers = makeFakeTimers();
      const handle = startParentWatchdog({
        parentPid: 42,
        probe,
        onDead,
        setIntervalFn: timers.setIntervalFn,
        clearIntervalFn: timers.clearIntervalFn,
      });
      handle.stop();
      expect(timers.cleared).toHaveLength(1);
      state.alive = false;
      timers.tickAll();
      expect(onDead).not.toHaveBeenCalled();
      expect(() => handle.stop()).not.toThrow();
    });

    it('默认轮询间隔为 250ms', () => {
      const probe = makeProbe({ ppid: 42, alive: true });
      const intervals: number[] = [];
      const handle = startParentWatchdog({
        parentPid: 42,
        probe,
        onDead: jest.fn(),
        setIntervalFn: ((handler: () => void, timeout: number) => {
          intervals.push(timeout);
          return { id: intervals.length } as unknown as ReturnType<typeof setInterval>;
        }) as (handler: () => void, timeout: number) => ReturnType<typeof setInterval>,
        clearIntervalFn: (() => undefined) as (handle: ReturnType<typeof setInterval>) => void,
      });
      expect(intervals).toEqual([PARENT_WATCHDOG_POLL_MS]);
      handle.stop();
    });
  });
});
