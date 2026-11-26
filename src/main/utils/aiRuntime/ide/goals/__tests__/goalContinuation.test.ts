/**
 * goalContinuation 守卫链测试（IDE #scheduleGoalContinuation PAR-52~54）
 */

import {
  shouldScheduleContinuation,
  consumeSuppressNext,
  createContinuationScheduler,
} from '../goalContinuation';
import { GoalModeState } from '../goalModeCore';

/** 构造 active 状态基线 */
function makeState(status: GoalModeState['goal']['status']): GoalModeState {
  return {
    enabled: true,
    mode: 'active',
    goal: {
      id: 'g1',
      objective: 'x',
      status,
      tokensUsed: 0,
      timeUsedSeconds: 0,
      createdAt: 1,
      updatedAt: 2,
    },
  };
}

/** 全通过基线上下文（active + 空闲 + 无 pending + 无 suppress） */
function baseCtx() {
  return {
    state: makeState('active'),
    isRunning: false,
    hasPendingUserInput: false,
    suppressNext: false,
  };
}

describe('shouldScheduleContinuation 守卫链', () => {
  it('全通过基线 → true', () => {
    expect(shouldScheduleContinuation(baseCtx())).toBe(true);
  });

  it('state 缺失 → false', () => {
    expect(shouldScheduleContinuation({ ...baseCtx(), state: undefined })).toBe(false);
  });

  it('enabled=false → false', () => {
    const state = baseCtx().state!;
    expect(shouldScheduleContinuation({ ...baseCtx(), state: { ...state, enabled: false } })).toBe(false);
  });

  it('status 非 active（budget-limited/paused/complete/dropped）→ false', () => {
    for (const status of ['budget-limited', 'paused', 'complete', 'dropped'] as const) {
      expect(shouldScheduleContinuation({ ...baseCtx(), state: makeState(status) })).toBe(false);
    }
  });

  it('轮进行中（isRunning）→ false（用户消息优先前置）', () => {
    expect(shouldScheduleContinuation({ ...baseCtx(), isRunning: true })).toBe(false);
  });

  it('有 pending 用户输入 → false（IDE #pendingSubmittedInput 让位）', () => {
    expect(shouldScheduleContinuation({ ...baseCtx(), hasPendingUserInput: true })).toBe(false);
  });

  it('suppressNext 置位 → false', () => {
    expect(shouldScheduleContinuation({ ...baseCtx(), suppressNext: true })).toBe(false);
  });
});

describe('consumeSuppressNext', () => {
  it('置位消费一次后复位', () => {
    let flag = true;
    expect(consumeSuppressNext(() => flag, () => { flag = false; })).toBe(true);
    expect(flag).toBe(false);
  });

  it('未置位读取不触发复位写', () => {
    let flag = false;
    expect(consumeSuppressNext(() => flag, () => { flag = true; })).toBe(false);
    expect(flag).toBe(false);
  });
});

describe('createContinuationScheduler 单次派发', () => {
  it('守卫通过时定时到期只派发一次', () => {
    const timers: Array<() => void> = [];
    const dispatched: string[] = [];
    const scheduler = createContinuationScheduler({
      evaluate: () => true,
      dispatch: (threadId) => dispatched.push(threadId),
      setTimeoutImpl: (fn) => {
        timers.push(fn);
        return timers.length;
      },
      delayMs: 1,
    });
    scheduler.schedule('t1');
    expect(timers.length).toBe(1);
    timers[0]();
    expect(dispatched).toEqual(['t1']);
    // info 定时触发后不重复派发
    scheduler.schedule('t2');
    scheduler.cancel('t2');
    expect(dispatched).toEqual(['t1']);
  });

  it('派发前复核失败时不派发', () => {
    const timers: Array<() => void> = [];
    const dispatched: string[] = [];
    let allowed = false;
    const scheduler = createContinuationScheduler({
      evaluate: () => allowed,
      dispatch: (threadId) => dispatched.push(threadId),
      setTimeoutImpl: (fn) => {
        timers.push(fn);
        return timers.length;
      },
      delayMs: 1,
    });
    scheduler.schedule('t1');
    timers[0]();
    expect(dispatched).toEqual([]);
    allowed = true;
    scheduler.schedule('t1');
    timers[1]();
    expect(dispatched).toEqual(['t1']);
  });
});
