/**
 * goalBudgetGuard / GoalModeRuntime 预算熔断测试
 * 覆盖步边界熔断判定、轮起点语义（active 才熔断）、熔断标记消费与子代理派发额度门
 */

import { GoalModeHost, GoalModeState, GoalTokenUsage } from '../goalModeCore';
import { GoalModeRuntime } from '../goalModeRuntime';
import { buildGoalBudgetStopNotice, judgeGoalSpawnBudget } from '../goalBudgetGuard';

/** 零值 usage */
const ZERO: GoalTokenUsage = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };

/** 可控宿主（内存态 + usage 可调） */
function makeHost(): {
  host: GoalModeHost;
  setUsage: (usage: GoalTokenUsage) => void;
  getState: () => GoalModeState | undefined;
} {
  let state: GoalModeState | undefined;
  let usage: GoalTokenUsage = { ...ZERO };
  const host: GoalModeHost = {
    getState: () => (state ? { ...state, goal: { ...state.goal } } : undefined),
    setState: (next) => {
      state = next ? { ...next, goal: { ...next.goal } } : undefined;
    },
    getCurrentUsage: () => ({ ...usage }),
    emit: () => undefined,
    persist: () => undefined,
    sendHiddenMessage: () => Promise.resolve(),
    now: () => 1_000_000,
  };
  return {
    host,
    setUsage: (next) => {
      usage = { ...next };
    },
    getState: () => state,
  };
}

describe('buildGoalBudgetStopNotice', () => {
  it('有预算输出用量/预算与恢复指引', () => {
    const text = buildGoalBudgetStopNotice({
      id: 'g1',
      objective: '目标',
      status: 'budget-limited',
      tokenBudget: 1000,
      tokensUsed: 1200,
      timeUsedSeconds: 0,
      createdAt: 0,
      updatedAt: 0,
    });
    expect(text).toContain('已用 1200 / 预算 1000');
    expect(text).toContain('/goal budget');
    expect(text).toContain('/goal drop');
  });

  it('无目标或无预算不输出提示', () => {
    expect(buildGoalBudgetStopNotice(undefined)).toBeUndefined();
    expect(
      buildGoalBudgetStopNotice({
        id: 'g1',
        objective: '目标',
        status: 'active',
        tokensUsed: 10,
        timeUsedSeconds: 0,
        createdAt: 0,
        updatedAt: 0,
      }),
    ).toBeUndefined();
  });
});

describe('judgeGoalSpawnBudget', () => {
  /** 可复用目标 */
  const goal = (tokensUsed: number, tokenBudget?: number) => ({
    id: 'g1',
    objective: '目标',
    status: 'active' as const,
    ...(tokenBudget !== undefined ? { tokenBudget } : {}),
    tokensUsed,
    timeUsedSeconds: 0,
    createdAt: 0,
    updatedAt: 0,
  });

  it('无目标 / 无预算放行', () => {
    expect(judgeGoalSpawnBudget({ goal: undefined, pendingTokens: 999 })).toEqual({ allowed: true });
    expect(judgeGoalSpawnBudget({ goal: goal(999), pendingTokens: 999 })).toEqual({ allowed: true });
  });

  it('已过账用量超预算拒绝并给出文案', () => {
    const verdict = judgeGoalSpawnBudget({ goal: goal(1200, 1000), pendingTokens: 0 });
    expect(verdict.allowed).toBe(false);
    expect(verdict.message).toContain('1200/1000');
  });

  it('未过账增量使总量触顶同样拒绝', () => {
    const verdict = judgeGoalSpawnBudget({ goal: goal(900, 1000), pendingTokens: 200 });
    expect(verdict.allowed).toBe(false);
    expect(verdict.message).toContain('1100/1000');
  });

  it('未触顶放行', () => {
    expect(judgeGoalSpawnBudget({ goal: goal(900, 1000), pendingTokens: 50 })).toEqual({ allowed: true });
  });
});

describe('GoalModeRuntime 步边界预算熔断', () => {
  it('轮起点 active + 预算：用量跨过预算即熔断', async () => {
    const h = makeHost();
    const rt = new GoalModeRuntime(h.host);
    await rt.createGoal({ objective: '目标', tokenBudget: 1000 });
    rt.onTurnStart('turn-1', { ...ZERO });

    h.setUsage({ input: 600, output: 100, cacheRead: 0, cacheWrite: 0 });
    expect(rt.shouldStopForBudget()).toBe(false);

    h.setUsage({ input: 1000, output: 100, cacheRead: 0, cacheWrite: 0 });
    expect(rt.shouldStopForBudget()).toBe(true);
    // info 触发标记只消费一次（轮末提示不重复）
    expect(rt.consumeBudgetStopTriggered()).toBe(true);
    expect(rt.consumeBudgetStopTriggered()).toBe(false);
  });

  it('轮起点已 budget-limited：用户主动继续轮不熔断（用户轮放行语义）', async () => {
    const h = makeHost();
    const rt = new GoalModeRuntime(h.host);
    await rt.createGoal({ objective: '目标', tokenBudget: 1000 });
    const state = h.getState()!;
    h.host.setState({ ...state, goal: { ...state.goal, status: 'budget-limited', tokensUsed: 2000 } });

    rt.onTurnStart('turn-2', { ...ZERO });
    h.setUsage({ input: 50_000, output: 1_000, cacheRead: 0, cacheWrite: 0 });
    expect(rt.shouldStopForBudget()).toBe(false);
  });

  it('无预算 / 目标暂停 / 未开轮：均不熔断', async () => {
    const noBudget = makeHost();
    const rtNoBudget = new GoalModeRuntime(noBudget.host);
    await rtNoBudget.createGoal({ objective: '无预算目标' });
    rtNoBudget.onTurnStart('turn-1', { ...ZERO });
    noBudget.setUsage({ input: 1_000_000, output: 0, cacheRead: 0, cacheWrite: 0 });
    expect(rtNoBudget.shouldStopForBudget()).toBe(false);

    const paused = makeHost();
    const rtPaused = new GoalModeRuntime(paused.host);
    await rtPaused.createGoal({ objective: '目标', tokenBudget: 10 });
    await rtPaused.pauseGoal();
    rtPaused.onTurnStart('turn-1', { ...ZERO });
    paused.setUsage({ input: 1_000_000, output: 0, cacheRead: 0, cacheWrite: 0 });
    expect(rtPaused.shouldStopForBudget()).toBe(false);

    const notStarted = makeHost();
    const rtNotStarted = new GoalModeRuntime(notStarted.host);
    await rtNotStarted.createGoal({ objective: '目标', tokenBudget: 10 });
    notStarted.setUsage({ input: 1_000_000, output: 0, cacheRead: 0, cacheWrite: 0 });
    expect(rtNotStarted.shouldStopForBudget()).toBe(false);
  });

  it('新轮开始清除上轮熔断标记（迟到标记不跨轮提示）', async () => {
    const h = makeHost();
    const rt = new GoalModeRuntime(h.host);
    await rt.createGoal({ objective: '目标', tokenBudget: 100 });
    rt.onTurnStart('turn-1', { ...ZERO });
    h.setUsage({ input: 200, output: 0, cacheRead: 0, cacheWrite: 0 });
    expect(rt.shouldStopForBudget()).toBe(true);
    rt.onTurnStart('turn-2', { ...ZERO });
    expect(rt.consumeBudgetStopTriggered()).toBe(false);
  });

  it('judgeSpawnBudget：轮内未过账增量计入额度判定', async () => {
    const h = makeHost();
    const rt = new GoalModeRuntime(h.host);
    await rt.createGoal({ objective: '目标', tokenBudget: 1000 });
    rt.onTurnStart('turn-1', { ...ZERO });
    h.setUsage({ input: 900, output: 50, cacheRead: 0, cacheWrite: 0 });
    expect(rt.judgeSpawnBudget().allowed).toBe(true);
    h.setUsage({ input: 990, output: 50, cacheRead: 0, cacheWrite: 0 });
    expect(rt.judgeSpawnBudget().allowed).toBe(false);
    expect(rt.judgeSpawnBudget().message).toContain('1040/1000');
  });
});
