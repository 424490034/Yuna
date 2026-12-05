/**
 * goalModeCore 状态机测试（迁移矩阵/记账/超限翻转/steer 防重发/恢复语义全覆盖）
 */

import {
  GoalModeState,
  GoalRuntimeEvent,
  GoalTokenUsage,
  goalTokenDelta,
} from '../goalModeCore';
import { GoalModeRuntime } from '../goalModeRuntime';

/** IDE GoalRuntimeHost 同构宿主接口（测试用最小 mock 面） */
interface HostMock {
  host: import('../goalModeCore').GoalModeHost;
  persisted: Array<{ mode: string; state?: GoalModeState }>;
  emitted: GoalRuntimeEvent[];
  hidden: Array<{ customType: string; content: string; deliverAs?: string }>;
  setUsage: (u: GoalTokenUsage) => void;
  getState: () => GoalModeState | undefined;
  advanceTime: (ms: number) => void;
}

/** 构造可控宿主（内存态 + 记录数组） */
function makeHost(opts?: { usage?: GoalTokenUsage }): HostMock {
  let state: GoalModeState | undefined;
  let usage: GoalTokenUsage = opts?.usage ?? {
    input: 0,
    output: 0,
    cacheRead: 0,
    cacheWrite: 0,
  };
  let now = 1_000_000;
  const persisted: Array<{ mode: string; state?: GoalModeState }> = [];
  const emitted: GoalRuntimeEvent[] = [];
  const hidden: Array<{ customType: string; content: string; deliverAs?: string }> = [];
  const host: import('../goalModeCore').GoalModeHost = {
    getState: () => (state ? { ...state, goal: { ...state.goal } } : undefined),
    setState: (s) => {
      state = s ? { ...s, goal: { ...s.goal } } : undefined;
    },
    getCurrentUsage: () => ({ ...usage }),
    emit: (e) => {
      emitted.push(e);
    },
    persist: (mode, s) => {
      persisted.push({ mode, ...(s ? { state: { ...s, goal: { ...s.goal } } } : {}) });
    },
    sendHiddenMessage: (m) => {
      hidden.push(m);
      return Promise.resolve();
    },
    now: () => now,
  };
  return {
    host,
    persisted,
    emitted,
    hidden,
    setUsage: (u) => {
      usage = { ...u };
    },
    getState: () => state,
    advanceTime: (ms) => {
      now += ms;
    },
  };
}

const ZERO: GoalTokenUsage = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };

describe('goalTokenDelta（IDE 口径）', () => {
  it('正增量三项求和（input+cacheWrite+output）', () => {
    const cur = { input: 40, output: 20, cacheRead: 500, cacheWrite: 30 };
    expect(goalTokenDelta(cur, ZERO)).toBe(90);
  });

  it('cacheRead 排除（复用前缀不计入预算）', () => {
    const cur = { input: 10, output: 5, cacheRead: 100000, cacheWrite: 0 };
    expect(goalTokenDelta(cur, ZERO)).toBe(15);
  });

  it('负增量逐项钳零', () => {
    const cur = { input: 5, output: 1, cacheRead: 0, cacheWrite: 0 };
    const base = { input: 100, output: 50, cacheRead: 0, cacheWrite: 0 };
    expect(goalTokenDelta(cur, base)).toBe(0);
  });
});

describe('GoalModeRuntime 迁移矩阵', () => {
  it('createGoal：空 objective 拒绝', async () => {
    const h = makeHost();
    const rt = new GoalModeRuntime(h.host);
    await expect(rt.createGoal({ objective: '   ' })).rejects.toThrow(
      'objective is required',
    );
  });

  it('createGoal：已有未收口 goal 拒绝', async () => {
    const h = makeHost();
    const rt = new GoalModeRuntime(h.host);
    await rt.createGoal({ objective: 'a' });
    await expect(rt.createGoal({ objective: 'b' })).rejects.toThrow(
      'already has a goal',
    );
  });

  it('createGoal：成功置 active + persist(goal) + 记账重置', async () => {
    const h = makeHost();
    const rt = new GoalModeRuntime(h.host);
    const state = await rt.createGoal({ objective: '读文件并报告', tokenBudget: 1000 });
    expect(state.enabled).toBe(true);
    expect(state.mode).toBe('active');
    expect(state.goal.status).toBe('active');
    expect(state.goal.tokensUsed).toBe(0);
    expect(state.goal.objective).toBe('读文件并报告');
    expect(h.persisted.at(-1)?.mode).toBe('goal');
  });

  it('createGoal：tokenBudget 非正整数拒绝', async () => {
    const h = makeHost();
    const rt = new GoalModeRuntime(h.host);
    await expect(rt.createGoal({ objective: 'x', tokenBudget: 0 })).rejects.toThrow();
    await expect(rt.createGoal({ objective: 'x', tokenBudget: 1.5 })).rejects.toThrow();
  });

  it('resumeGoal：无 goal 抛 No paused goal', async () => {
    const h = makeHost();
    const rt = new GoalModeRuntime(h.host);
    await expect(rt.resumeGoal()).rejects.toThrow('No paused goal.');
  });

  it('resumeGoal：complete 态拒绝', async () => {
    const h = makeHost();
    const rt = new GoalModeRuntime(h.host);
    await rt.createGoal({ objective: 'x' });
    await rt.completeGoalFromTool();
    await expect(rt.resumeGoal()).rejects.toThrow('Goal is already complete.');
  });

  it('resumeGoal：paused → active + persist(goal)', async () => {
    const h = makeHost();
    const rt = new GoalModeRuntime(h.host);
    await rt.createGoal({ objective: 'x' });
    await rt.pauseGoal();
    const resumed = await rt.resumeGoal();
    expect(resumed.enabled).toBe(true);
    expect(resumed.goal.status).toBe('active');
    expect(h.persisted.at(-1)?.mode).toBe('goal');
  });

  it('resumeGoal：预算已耗尽保持 budget-limited，提高预算后复活 active', async () => {
    const h = makeHost();
    const rt = new GoalModeRuntime(h.host);
    await rt.createGoal({ objective: 'x', tokenBudget: 100 });
    rt.onTurnStart('turn-1', { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 });
    h.setUsage({ input: 100, output: 0, cacheRead: 0, cacheWrite: 0 });
    await rt.flushUsage('suppressed');
    await rt.pauseGoal();
    const resumed = await rt.resumeGoal();
    expect(resumed.goal.status).toBe('budget-limited');
    const raised = await rt.onBudgetMutated(1_000);
    expect(raised?.goal.status).toBe('active');
    expect(raised?.enabled).toBe(true);
  });

  it('onBudgetMutated：预算压到已用量以下落 budget-limited 并 steer 一次', async () => {
    const h = makeHost();
    const rt = new GoalModeRuntime(h.host);
    await rt.createGoal({ objective: 'x', tokenBudget: 1_000 });
    rt.onTurnStart('turn-1', { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 });
    h.setUsage({ input: 200, output: 0, cacheRead: 0, cacheWrite: 0 });
    await rt.flushUsage('suppressed');
    const limited = await rt.onBudgetMutated(100);
    expect(limited?.goal.status).toBe('budget-limited');
    expect(h.hidden.filter((m) => m.customType === 'goal-budget-limit')).toHaveLength(1);
  });

  it('pauseGoal：active → paused + persist(goal_paused)', async () => {
    const h = makeHost();
    const rt = new GoalModeRuntime(h.host);
    await rt.createGoal({ objective: 'x' });
    const paused = await rt.pauseGoal();
    expect(paused?.enabled).toBe(false);
    expect(paused?.goal.status).toBe('paused');
    expect(h.persisted.at(-1)?.mode).toBe('goal_paused');
  });

  it('dropGoal：置 dropped + emit + 清 state + persist(none)', async () => {
    const h = makeHost();
    const rt = new GoalModeRuntime(h.host);
    await rt.createGoal({ objective: 'x' });
    const dropped = await rt.dropGoal();
    expect(dropped?.status).toBe('dropped');
    expect(h.getState()).toBeUndefined();
    expect(h.persisted.at(-1)?.mode).toBe('none');
    const last = h.emitted.at(-1);
    expect(last?.type).toBe('goal_updated');
  });

  it('completeGoalFromTool：无 goal 抛错', async () => {
    const h = makeHost();
    const rt = new GoalModeRuntime(h.host);
    await expect(rt.completeGoalFromTool()).rejects.toThrow();
  });

  it('completeGoalFromTool：exiting + reason=completed + persist(goal)', async () => {
    const h = makeHost();
    const rt = new GoalModeRuntime(h.host);
    await rt.createGoal({ objective: 'x' });
    const goal = await rt.completeGoalFromTool();
    expect(goal.status).toBe('complete');
    const st = h.getState();
    expect(st?.enabled).toBe(false);
    expect(st?.mode).toBe('exiting');
    expect(st?.reason).toBe('completed');
    expect(h.persisted.at(-1)?.mode).toBe('goal');
  });

  it('completeGoalFromTool：重复 complete 拒绝', async () => {
    const h = makeHost();
    const rt = new GoalModeRuntime(h.host);
    await rt.createGoal({ objective: 'x' });
    await rt.completeGoalFromTool();
    await expect(rt.completeGoalFromTool()).rejects.toThrow('already complete');
  });
});

describe('GoalModeRuntime 记账（flushUsage）', () => {
  it('tokenDelta 入账 + baseline 前移 + cacheRead 不计', async () => {
    const h = makeHost();
    const rt = new GoalModeRuntime(h.host);
    await rt.createGoal({ objective: 'x' });
    rt.onTurnStart('t1', { input: 10, output: 0, cacheRead: 0, cacheWrite: 0 });
    h.setUsage({ input: 50, output: 20, cacheRead: 99999, cacheWrite: 5 });
    await rt.flushUsage('allowed');
    expect(h.getState()?.goal.tokensUsed).toBe(65);
  });

  it('墙钟入账（now 推进 → timeUsedSeconds）', async () => {
    const h = makeHost();
    const rt = new GoalModeRuntime(h.host);
    await rt.createGoal({ objective: 'x' });
    h.advanceTime(5000);
    rt.onTurnStart('t1', ZERO);
    h.setUsage({ input: 1, output: 1, cacheRead: 0, cacheWrite: 0 });
    await rt.flushUsage('allowed');
    expect(h.getState()?.goal.timeUsedSeconds).toBe(5);
  });

  it('超限翻转 budget-limited + steer 恰一次（budgetReportedFor 防重发）', async () => {
    const h = makeHost();
    const rt = new GoalModeRuntime(h.host);
    await rt.createGoal({ objective: 'x', tokenBudget: 100 });
    rt.onTurnStart('t1', ZERO);
    h.setUsage({ input: 80, output: 30, cacheRead: 0, cacheWrite: 0 });
    await rt.flushUsage('allowed');
    expect(h.getState()?.goal.status).toBe('budget-limited');
    expect(h.hidden).toHaveLength(1);
    expect(h.hidden[0].customType).toBe('goal-budget-limit');
    expect(h.hidden[0].deliverAs).toBe('steer');
    // info 二次 flush 不重发 steer
    h.setUsage({ input: 120, output: 30, cacheRead: 0, cacheWrite: 0 });
    await rt.flushUsage('allowed');
    expect(h.hidden).toHaveLength(1);
  });

  it('suppressed steering 不触发 steer', async () => {
    const h = makeHost();
    const rt = new GoalModeRuntime(h.host);
    await rt.createGoal({ objective: 'x', tokenBudget: 10 });
    rt.onTurnStart('t1', ZERO);
    h.setUsage({ input: 50, output: 0, cacheRead: 0, cacheWrite: 0 });
    await rt.flushUsage('suppressed');
    expect(h.getState()?.goal.status).toBe('budget-limited');
    expect(h.hidden).toHaveLength(0);
  });

  it('onToolCompleted：goal 工具自身跳过', async () => {
    const h = makeHost();
    const rt = new GoalModeRuntime(h.host);
    await rt.createGoal({ objective: 'x' });
    rt.onTurnStart('t1', ZERO);
    await rt.onToolCompleted('goal');
    // info 无 usage 变化，无任何入账与副作用即通过（不抛错）
    expect(h.getState()?.goal.tokensUsed).toBe(0);
  });

  it('onAgentEnd：收账后清 turnSnapshot', async () => {
    const h = makeHost();
    const rt = new GoalModeRuntime(h.host);
    await rt.createGoal({ objective: 'x' });
    rt.onTurnStart('t1', ZERO);
    h.setUsage({ input: 10, output: 5, cacheRead: 0, cacheWrite: 0 });
    await rt.onAgentEnd();
    expect(h.getState()?.goal.tokensUsed).toBe(15);
  });
});

describe('GoalModeRuntime 中断与恢复', () => {
  it('onTaskAborted：interrupted → active 转 paused', async () => {
    const h = makeHost();
    const rt = new GoalModeRuntime(h.host);
    await rt.createGoal({ objective: 'x' });
    rt.onTurnStart('t1', ZERO);
    h.setUsage({ input: 10, output: 0, cacheRead: 0, cacheWrite: 0 });
    await rt.onTaskAborted('interrupted');
    const st = h.getState();
    expect(st?.goal.status).toBe('paused');
    expect(st?.enabled).toBe(false);
    expect(st?.goal.tokensUsed).toBe(10);
  });

  it('onTaskAborted：internal 仅收账不改状态', async () => {
    const h = makeHost();
    const rt = new GoalModeRuntime(h.host);
    await rt.createGoal({ objective: 'x' });
    rt.onTurnStart('t1', ZERO);
    h.setUsage({ input: 10, output: 0, cacheRead: 0, cacheWrite: 0 });
    await rt.onTaskAborted('internal');
    expect(h.getState()?.goal.status).toBe('active');
    expect(h.getState()?.goal.tokensUsed).toBe(10);
  });

  it('onThreadResumed：preserveActiveGoal 保 active', async () => {
    const h = makeHost();
    const rt = new GoalModeRuntime(h.host);
    await rt.createGoal({ objective: 'x' });
    const st = await rt.onThreadResumed({ preserveActiveGoal: true });
    expect(st?.enabled).toBe(true);
    expect(st?.goal.status).toBe('active');
  });

  it('onThreadResumed：缺省 active → paused', async () => {
    const h = makeHost();
    const rt = new GoalModeRuntime(h.host);
    await rt.createGoal({ objective: 'x' });
    const st = await rt.onThreadResumed();
    expect(st?.enabled).toBe(false);
    expect(st?.goal.status).toBe('paused');
  });
});

describe('GoalModeRuntime 提示词构建', () => {
  it('buildActivePrompt：非 enabled 返回 undefined', async () => {
    const h = makeHost();
    const rt = new GoalModeRuntime(h.host);
    expect(rt.buildActivePrompt()).toBeUndefined();
    await rt.createGoal({ objective: 'x' });
    await rt.pauseGoal();
    expect(rt.buildActivePrompt()).toBeUndefined();
  });

  it('buildActivePrompt：active 态渲染含 objective 与预算', async () => {
    const h = makeHost();
    const rt = new GoalModeRuntime(h.host);
    await rt.createGoal({ objective: '验证登录功能', tokenBudget: 5000 });
    const prompt = rt.buildActivePrompt();
    expect(prompt).toContain('goal_context');
    expect(prompt).toContain('验证登录功能');
    expect(prompt).toContain('5000');
  });

  it('buildContinuationPrompt：active 态渲染六步审计', async () => {
    const h = makeHost();
    const rt = new GoalModeRuntime(h.host);
    await rt.createGoal({ objective: 'x' });
    expect(rt.buildContinuationPrompt()).toContain('complete');
  });
});

describe('GoalModeRuntime 非法迁移与多目标', () => {
  it('resumeGoal：dropped 态拒绝', async () => {
    const h = makeHost();
    const rt = new GoalModeRuntime(h.host);
    const created = await rt.createGoal({ objective: 'x' });
    h.host.setState({
      ...created,
      enabled: false,
      goal: { ...created.goal, status: 'dropped' },
    });
    await expect(rt.resumeGoal()).rejects.toThrow(
      'illegal goal transition: dropped -> active',
    );
  });

  it('pauseGoal：complete 态拒绝', async () => {
    const h = makeHost();
    const rt = new GoalModeRuntime(h.host);
    await rt.createGoal({ objective: 'x' });
    await rt.completeGoalFromTool();
    await expect(rt.pauseGoal()).rejects.toThrow(
      'illegal goal transition: complete -> paused',
    );
  });

  it('dropGoal：complete 态拒绝', async () => {
    const h = makeHost();
    const rt = new GoalModeRuntime(h.host);
    await rt.createGoal({ objective: 'x' });
    await rt.completeGoalFromTool();
    await expect(rt.dropGoal()).rejects.toThrow(
      'illegal goal transition: complete -> dropped',
    );
  });

  it('complete 后可创建新目标（多目标顺序推进）', async () => {
    const h = makeHost();
    const rt = new GoalModeRuntime(h.host);
    await rt.createGoal({ objective: 'first' });
    await rt.completeGoalFromTool();
    const second = await rt.createGoal({ objective: 'second' });
    expect(second.goal.objective).toBe('second');
    expect(second.goal.status).toBe('active');
  });

  it('drop 后可创建新目标（无幽灵目标）', async () => {
    const h = makeHost();
    const rt = new GoalModeRuntime(h.host);
    await rt.createGoal({ objective: 'first' });
    await rt.dropGoal();
    expect(h.getState()).toBeUndefined();
    const second = await rt.createGoal({ objective: 'second' });
    expect(second.goal.objective).toBe('second');
  });
});

describe('GoalModeRuntime 预算进度', () => {
  it('无 goal → undefined', () => {
    const h = makeHost();
    const rt = new GoalModeRuntime(h.host);
    expect(rt.getBudgetProgress()).toBeUndefined();
  });

  it('有预算正常用量 → 返回结构化 token 进度', async () => {
    const h = makeHost();
    const rt = new GoalModeRuntime(h.host);
    await rt.createGoal({ objective: 'x', tokenBudget: 1000 });
    rt.onTurnStart('t1', ZERO);
    h.setUsage({ input: 500, output: 0, cacheRead: 0, cacheWrite: 0 });
    await rt.flushUsage('suppressed');
    const progress = rt.getBudgetProgress();
    expect(progress?.state).toBe('ok');
    expect(progress?.dimensions.token.percent).toBe(50);
    expect(progress?.dimensions.time.state).toBe('off');
  });

  it('超限 → 进度 exceeded 且 reason 指向 token 维度', async () => {
    const h = makeHost();
    const rt = new GoalModeRuntime(h.host);
    await rt.createGoal({ objective: 'x', tokenBudget: 100 });
    rt.onTurnStart('t1', ZERO);
    h.setUsage({ input: 150, output: 0, cacheRead: 0, cacheWrite: 0 });
    await rt.flushUsage('suppressed');
    const progress = rt.getBudgetProgress();
    expect(progress?.state).toBe('exceeded');
    expect(progress?.reason?.kind).toBe('token');
    expect(progress?.reason?.used).toBe(150);
    expect(rt.peekState()?.goal.status).toBe('budget-limited');
  });
});

describe('GoalModeRuntime 记账串行化（并发不交错）', () => {
  it('并发 flush 按增量累计，不丢 token', async () => {
    const h = makeHost();
    const rt = new GoalModeRuntime(h.host);
    await rt.createGoal({ objective: 'x', tokenBudget: 10_000 });
    rt.onTurnStart('t1', ZERO);
    h.setUsage({ input: 50, output: 0, cacheRead: 0, cacheWrite: 0 });
    const first = rt.flushUsage('allowed', {
      input: 50,
      output: 0,
      cacheRead: 0,
      cacheWrite: 0,
    });
    h.setUsage({ input: 100, output: 0, cacheRead: 0, cacheWrite: 0 });
    const second = rt.flushUsage('allowed', {
      input: 100,
      output: 0,
      cacheRead: 0,
      cacheWrite: 0,
    });
    await Promise.all([first, second]);
    expect(h.getState()?.goal.tokensUsed).toBe(100);
  });

  it('并发 flush + 预算变更：预算与 token 互不覆盖', async () => {
    const h = makeHost();
    const rt = new GoalModeRuntime(h.host);
    await rt.createGoal({ objective: 'x', tokenBudget: 1_000 });
    rt.onTurnStart('t1', ZERO);
    h.setUsage({ input: 80, output: 0, cacheRead: 0, cacheWrite: 0 });
    const flushed = rt.flushUsage('allowed', {
      input: 80,
      output: 0,
      cacheRead: 0,
      cacheWrite: 0,
    });
    const budgeted = rt.onBudgetMutated(200);
    const [, state] = await Promise.all([flushed, budgeted]);
    expect(state?.goal.tokenBudget).toBe(200);
    expect(state?.goal.tokensUsed).toBe(80);
  });

  it('abort 与并发 flush：预算 steer 只发一次', async () => {
    const h = makeHost();
    const rt = new GoalModeRuntime(h.host);
    await rt.createGoal({ objective: 'x', tokenBudget: 100 });
    rt.onTurnStart('t1', ZERO);
    const over = { input: 200, output: 0, cacheRead: 0, cacheWrite: 0 };
    h.setUsage(over);
    const first = rt.flushUsage('allowed', over);
    const second = rt.flushUsage('allowed', over);
    const aborted = rt.onTaskAborted('internal');
    await Promise.all([first, second, aborted]);
    expect(h.hidden.filter((m) => m.customType === 'goal-budget-limit')).toHaveLength(1);
    expect(h.getState()?.goal.tokensUsed).toBe(200);
    expect(h.getState()?.goal.status).toBe('budget-limited');
  });

  it('中断与超限 flush 串行：只 steer 一次且不重复记 token', async () => {
    const h = makeHost();
    const rt = new GoalModeRuntime(h.host);
    await rt.createGoal({ objective: 'x', tokenBudget: 100 });
    rt.onTurnStart('t1', ZERO);
    const over = { input: 200, output: 0, cacheRead: 0, cacheWrite: 0 };
    h.setUsage(over);
    const flushed = rt.flushUsage('allowed', over);
    const aborted = rt.onTaskAborted('interrupted');
    await Promise.all([flushed, aborted]);
    expect(h.hidden.filter((m) => m.customType === 'goal-budget-limit')).toHaveLength(1);
    expect(h.getState()?.goal.tokensUsed).toBe(200);
    expect(h.getState()?.goal.status).toBe('budget-limited');
  });

  it('并发收账后轮基线前移：后续 flush 不重复计入同一 usage', async () => {
    const h = makeHost();
    const rt = new GoalModeRuntime(h.host);
    await rt.createGoal({ objective: 'x', tokenBudget: 10_000 });
    rt.onTurnStart('t1', ZERO);
    h.setUsage({ input: 30, output: 10, cacheRead: 0, cacheWrite: 5 });
    await Promise.all([
      rt.flushUsage('suppressed'),
      rt.flushUsage('suppressed'),
      rt.flushUsage('suppressed'),
    ]);
    expect(h.getState()?.goal.tokensUsed).toBe(45);
  });
});
