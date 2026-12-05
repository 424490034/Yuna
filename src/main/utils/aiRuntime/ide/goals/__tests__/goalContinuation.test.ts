/**
 * goalContinuation 守卫链测试（IDE #scheduleGoalContinuation PAR-52~54）
 */

import {
  shouldScheduleContinuation,
  evaluateGoalContinuation,
  consumeSuppressNext,
  createContinuationScheduler,
  goalContinuationActivity,
  settleGoalContinuationProgress,
  INITIAL_GOAL_CONTINUATION_PROGRESS,
  GoalContinuationProgressRegistry,
} from '../goalContinuation';
import type {
  GoalContinuationActivityMessage,
  GoalModeState,
} from '../goalModeCore';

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

/** 构造带 token 预算与用量的 active 状态 */
function makeBudgetState(
  tokensUsed: number,
  tokenBudget?: number,
): GoalModeState {
  const state = makeState('active');
  return { ...state, goal: { ...state.goal, tokensUsed, tokenBudget } };
}

describe('evaluateGoalContinuation 明确阻断原因', () => {
  it('预算超限 → allowed=false + budget-exceeded + 维度原因', () => {
    const decision = evaluateGoalContinuation({
      ...baseCtx(),
      state: makeBudgetState(120, 100),
    });
    expect(decision.allowed).toBe(false);
    expect(decision.reason).toBe('budget-exceeded');
    expect(decision.budgetReason).toEqual({
      code: 'goal-budget-exceeded',
      kind: 'token',
      used: 120,
      budget: 100,
      percent: 120,
    });
  });

  it('接近但未超限 → 仍允许续跑', () => {
    const decision = evaluateGoalContinuation({
      ...baseCtx(),
      state: makeBudgetState(850, 1000),
    });
    expect(decision.allowed).toBe(true);
    expect(decision.reason).toBeUndefined();
  });

  it('无预算 → 允许续跑（预算维度 off）', () => {
    const decision = evaluateGoalContinuation({
      ...baseCtx(),
      state: makeBudgetState(9999),
    });
    expect(decision.allowed).toBe(true);
  });

  it('未启用优先返回 disabled', () => {
    const decision = evaluateGoalContinuation({
      ...baseCtx(),
      state: { ...makeBudgetState(120, 100), enabled: false },
    });
    expect(decision.allowed).toBe(false);
    expect(decision.reason).toBe('disabled');
  });

  it('非 active 且未超限 → not-active', () => {
    const decision = evaluateGoalContinuation({
      ...baseCtx(),
      state: makeState('paused'),
    });
    expect(decision.allowed).toBe(false);
    expect(decision.reason).toBe('not-active');
  });

  it('忙/pending/抑制/后台任务分别给出原因', () => {
    expect(
      evaluateGoalContinuation({ ...baseCtx(), isRunning: true }).reason,
    ).toBe('running');
    expect(
      evaluateGoalContinuation({ ...baseCtx(), hasPendingUserInput: true })
        .reason,
    ).toBe('pending-input');
    expect(
      evaluateGoalContinuation({ ...baseCtx(), suppressNext: true }).reason,
    ).toBe('suppressed');
    expect(
      evaluateGoalContinuation({ ...baseCtx(), waitingForBackgroundWork: true })
        .reason,
    ).toBe('background-work');
  });
});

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

  it('等待后台子代理/异步任务 → false（不派发也不误停）', () => {
    expect(
      shouldScheduleContinuation({ ...baseCtx(), waitingForBackgroundWork: true }),
    ).toBe(false);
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

/** 构造带一次工具调用与结果的活动消息 */
function activityWithCall(name: string, args: unknown, result: string): GoalContinuationActivityMessage[] {
  return [
    { role: 'assistant', content: [{ type: 'toolCall', name, arguments: args }] },
    { role: 'toolResult', toolName: name, content: result, isError: false },
  ];
}

describe('goalContinuationActivity 活动指纹', () => {
  it('空轮返回空串', () => {
    expect(goalContinuationActivity([])).toBe('');
  });

  it('相同工具调用与结果 → 指纹相同', () => {
    const a = goalContinuationActivity(activityWithCall('read_file', { path: 'a.ts' }, 'ok'));
    const b = goalContinuationActivity(activityWithCall('read_file', { path: 'a.ts' }, 'ok'));
    expect(a).not.toBe('');
    expect(a).toBe(b);
  });

  it('参数键序不同 → 指纹仍相同（稳定序列化）', () => {
    const a = goalContinuationActivity(activityWithCall('read_file', { a: 1, b: 2 }, 'ok'));
    const b = goalContinuationActivity(activityWithCall('read_file', { b: 2, a: 1 }, 'ok'));
    expect(a).toBe(b);
  });

  it('不同工具调用/结果 → 指纹不同', () => {
    const a = goalContinuationActivity(activityWithCall('read_file', { path: 'a.ts' }, 'ok'));
    const b = goalContinuationActivity(activityWithCall('read_file', { path: 'b.ts' }, 'ok'));
    const c = goalContinuationActivity(activityWithCall('read_file', { path: 'a.ts' }, 'changed'));
    expect(a).not.toBe(b);
    expect(a).not.toBe(c);
  });

  it('非 toolCall 文本块不参与指纹', () => {
    const message: GoalContinuationActivityMessage = {
      role: 'assistant',
      content: [{ type: 'text', text: '一段叙述' }],
    };
    expect(goalContinuationActivity([message])).toBe('');
  });
});

describe('settleGoalContinuationProgress 无进展抑制', () => {
  it('首个续跑轮有进展 → 不抑制', () => {
    const next = settleGoalContinuationProgress(INITIAL_GOAL_CONTINUATION_PROGRESS, {
      isContinuationTurn: true,
      activity: 'a',
    });
    expect(next.suppressNext).toBe(false);
    expect(next.previousActivity).toBe('a');
  });

  it('续跑轮与上轮相同 → 抑制下一轮', () => {
    const first = settleGoalContinuationProgress(INITIAL_GOAL_CONTINUATION_PROGRESS, {
      isContinuationTurn: true,
      activity: 'a',
    });
    const second = settleGoalContinuationProgress(first, {
      isContinuationTurn: true,
      activity: 'a',
    });
    expect(second.suppressNext).toBe(true);
  });

  it('续跑轮活动与上轮不同 → 不抑制', () => {
    const first = settleGoalContinuationProgress(INITIAL_GOAL_CONTINUATION_PROGRESS, {
      isContinuationTurn: true,
      activity: 'a',
    });
    const second = settleGoalContinuationProgress(first, {
      isContinuationTurn: true,
      activity: 'b',
    });
    expect(second.suppressNext).toBe(false);
    expect(second.previousActivity).toBe('b');
  });

  it('空续跑轮 → 抑制下一轮', () => {
    const next = settleGoalContinuationProgress(INITIAL_GOAL_CONTINUATION_PROGRESS, {
      isContinuationTurn: true,
      activity: '',
    });
    expect(next.suppressNext).toBe(true);
  });

  it('非续跑轮（host prompt/后台投递）重新武装', () => {
    const suppressed = settleGoalContinuationProgress(INITIAL_GOAL_CONTINUATION_PROGRESS, {
      isContinuationTurn: true,
      activity: 'a',
    });
    const rearmed = settleGoalContinuationProgress(suppressed, {
      isContinuationTurn: false,
    });
    expect(rearmed.suppressNext).toBe(false);
    expect(rearmed.previousActivity).toBeUndefined();
  });

  it('等待后台子代理/长任务时不抑制且保留上轮指纹', () => {
    const first = settleGoalContinuationProgress(INITIAL_GOAL_CONTINUATION_PROGRESS, {
      isContinuationTurn: true,
      activity: 'a',
    });
    const waiting = settleGoalContinuationProgress(first, {
      isContinuationTurn: true,
      activity: '',
      waitingForBackgroundWork: true,
    });
    expect(waiting.suppressNext).toBe(false);
    expect(waiting.previousActivity).toBe('a');
  });
});

describe('GoalContinuationProgressRegistry 线程登记', () => {
  it('登记后读取抑制；reset 重新武装', () => {
    const registry = new GoalContinuationProgressRegistry();
    expect(registry.isSuppressed('t1')).toBe(false);
    registry.settle('t1', { isContinuationTurn: true, activity: '' });
    expect(registry.isSuppressed('t1')).toBe(true);
    registry.reset('t1');
    expect(registry.isSuppressed('t1')).toBe(false);
  });

  it('不同线程互不影响', () => {
    const registry = new GoalContinuationProgressRegistry();
    registry.settle('t1', { isContinuationTurn: true, activity: '' });
    registry.settle('t2', { isContinuationTurn: true, activity: 'a' });
    expect(registry.isSuppressed('t1')).toBe(true);
    expect(registry.isSuppressed('t2')).toBe(false);
  });
});
