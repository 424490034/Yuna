// info IDE 窗口加载恢复测试：失败/超时有限重试，耗尽兜底显示，就绪后忽略迟到失败

import {
  createIdeLoadRecoveryController,
  IDE_URL_LOAD_MAX_ATTEMPTS,
  IDE_URL_LOAD_RETRY_DELAY_MS,
  IDE_URL_LOAD_TIMEOUT_MS,
  type IdeLoadRecoveryTimers,
} from '../ideWinLoadRecovery';

/** 假时钟：手工推进时间并收集触发回调 */
function createFakeClock(): IdeLoadRecoveryTimers & { advance(ms: number): number } {
  type Entry = { at: number; handler: () => void; id: number };
  const entries: Entry[] = [];
  let now = 0;
  let seq = 0;
  return {
    set: (handler, ms) => {
      seq += 1;
      entries.push({ at: now + ms, handler, id: seq });
      return seq;
    },
    clear: (handle) => {
      const id = handle as number;
      const idx = entries.findIndex((e) => e.id === id);
      if (idx >= 0) {
        entries.splice(idx, 1);
      }
    },
    advance: (ms) => {
      now += ms;
      let fired = 0;
      for (;;) {
        const due = entries.filter((e) => e.at <= now).sort((a, b) => a.at - b.at)[0];
        if (!due) {
          break;
        }
        entries.splice(entries.findIndex((e) => e.id === due.id), 1);
        due.handler();
        fired += 1;
      }
      return fired;
    },
  };
}

/** 测试窗口桩 */
function createWindowStub(destroyed = false) {
  const calls: string[] = [];
  return {
    calls,
    isDestroyed: () => destroyed,
    showWindow: () => calls.push('show'),
  };
}

describe('createIdeLoadRecoveryController', () => {
  it('attempt 立即执行加载并挂超时看门狗', () => {
    const clock = createFakeClock();
    const win = createWindowStub();
    let loads = 0;
    const ctrl = createIdeLoadRecoveryController(win, () => loads++, { timers: clock });
    ctrl.attempt();
    expect(loads).toBe(1);
    expect(clock.advance(IDE_URL_LOAD_TIMEOUT_MS - 1)).toBe(0);
    expect(win.calls).toEqual([]);
  });

  it('加载超时后按间隔重试，重试耗尽兜底显示窗口', () => {
    const clock = createFakeClock();
    const win = createWindowStub();
    let loads = 0;
    const ctrl = createIdeLoadRecoveryController(win, () => loads++, { timers: clock });
    ctrl.attempt();
    // info 首次超时 + 3 次重试全部超时后触发兜底显示
    for (let i = 0; i < IDE_URL_LOAD_MAX_ATTEMPTS; i++) {
      clock.advance(IDE_URL_LOAD_TIMEOUT_MS);
      if (i < IDE_URL_LOAD_MAX_ATTEMPTS - 1) {
        clock.advance(IDE_URL_LOAD_RETRY_DELAY_MS);
      }
    }
    expect(loads).toBe(IDE_URL_LOAD_MAX_ATTEMPTS);
    expect(win.calls).toEqual(['show']);
  });

  it('加载失败先于超时到达时立即重试（不等超时）', () => {
    const clock = createFakeClock();
    const win = createWindowStub();
    let loads = 0;
    const ctrl = createIdeLoadRecoveryController(win, () => loads++, { timers: clock });
    ctrl.attempt();
    clock.advance(100);
    ctrl.notifyFailure();
    expect(clock.advance(IDE_URL_LOAD_RETRY_DELAY_MS - 1)).toBe(0);
    clock.advance(1);
    expect(loads).toBe(2);
  });

  it('notifyReady 后看门狗失效且迟到失败被忽略', () => {
    const clock = createFakeClock();
    const win = createWindowStub();
    let loads = 0;
    const ctrl = createIdeLoadRecoveryController(win, () => loads++, { timers: clock });
    ctrl.attempt();
    ctrl.notifyReady();
    clock.advance(IDE_URL_LOAD_TIMEOUT_MS + IDE_URL_LOAD_RETRY_DELAY_MS * 10);
    ctrl.notifyFailure();
    expect(loads).toBe(1);
    expect(win.calls).toEqual([]);
  });

  it('窗口销毁后不再重试也不再兜底显示', () => {
    const clock = createFakeClock();
    const win = createWindowStub(true);
    let loads = 0;
    const ctrl = createIdeLoadRecoveryController(win, () => loads++, { timers: clock });
    ctrl.attempt();
    ctrl.notifyFailure();
    clock.advance(IDE_URL_LOAD_TIMEOUT_MS * 5);
    expect(loads).toBe(0);
    expect(win.calls).toEqual([]);
  });
});
