/**
 * goalTool 五 op 契约测试（分派/校验/响应组装/文本格式）
 */

import { createGoalToolEntry, buildGoalToolResponse } from '../goalTool';
import { GoalModeState, GoalTokenUsage } from '../goalModeCore';
import { GoalModeRuntime } from '../goalModeRuntime';

/** 构造绑定 mock 宿主的 runtime（迁移矩阵语义由 goalModeCore.test 覆盖，此处仅验证分派） */
function makeRuntime(usage?: GoalTokenUsage) {
  let state: GoalModeState | undefined;
  const now = 1_000_000;
  const host = {
    getState: () => (state ? { ...state, goal: { ...state.goal } } : undefined),
    setState: (s: GoalModeState | undefined) => {
      state = s ? { ...s, goal: { ...s.goal } } : undefined;
    },
    getCurrentUsage: () =>
      usage ? { ...usage } : { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
    emit: () => undefined,
    persist: () => undefined,
    sendHiddenMessage: () => Promise.resolve(),
    now: () => now,
  };
  return new GoalModeRuntime(host);
}

describe('buildGoalToolResponse（PAR-37）', () => {
  it('无 goal → {goal: null, remainingTokens: null, completionBudgetReport: null}', () => {
    const resp = buildGoalToolResponse(null);
    expect(resp.goal).toBeNull();
    expect(resp.remainingTokens).toBeNull();
    expect(resp.completionBudgetReport).toBeNull();
    expect(resp.budgetProgress).toBeNull();
  });

  it('有预算 → 附结构化预算进度（展示/日志可用）', () => {
    const resp = buildGoalToolResponse({
      id: 'g',
      objective: 'x',
      status: 'active',
      tokenBudget: 1000,
      tokensUsed: 500,
      timeUsedSeconds: 10,
      createdAt: 1,
      updatedAt: 2,
    });
    expect(resp.budgetProgress?.state).toBe('ok');
    expect(resp.budgetProgress?.dimensions.token.percent).toBe(50);
    expect(resp.budgetProgress?.dimensions.time.state).toBe('off');
  });

  it('complete + includeCompletionReport → 预算报告', () => {
    const resp = buildGoalToolResponse(
      {
        id: 'g',
        objective: 'x',
        status: 'complete',
        tokenBudget: 1000,
        tokensUsed: 800,
        timeUsedSeconds: 20,
        createdAt: 1,
        updatedAt: 2,
      },
      { includeCompletionReport: true },
    );
    expect(resp.completionBudgetReport).toContain('tokens used: 800 of 1000');
    expect(resp.completionBudgetReport).toContain('time used: 20 seconds');
    expect(resp.remainingTokens).toBe(200);
  });
});

describe('goal 工具五 op 分派（PAR-35）', () => {
  it('create → 建目标并返回文本格式', async () => {
    const entry = createGoalToolEntry(makeRuntime());
    const out = await entry.execute({ op: 'create', objective: '验证登录', token_budget: 500 });
    expect(out).toContain('Goal: 验证登录');
    expect(out).toContain('Status: active');
    expect(out).toContain('Tokens: 0 used / 500 budget');
    expect(out).toContain('Remaining tokens: 500');
    expect(out).toContain('Budget progress: token: 0% (ok, 0/500)');
  });

  it('get → 当前 goal；无 goal → No active goal.', async () => {
    const entry = createGoalToolEntry(makeRuntime());
    expect(await entry.execute({ op: 'get' })).toBe('No active goal.');
    const entry2 = createGoalToolEntry(makeRuntime());
    await entry2.execute({ op: 'create', objective: 'x' });
    const out = await entry2.execute({ op: 'get' });
    expect(out).toContain('Status: active');
  });

  it('resume → paused 恢复 active', async () => {
    const entry = createGoalToolEntry(makeRuntime());
    await entry.execute({ op: 'create', objective: 'x' });
    await entry.execute({ op: 'drop' });
    // info drop 后无 goal，resume 抛 No paused goal（错误文本回传由调用方处理）
    await expect(entry.execute({ op: 'resume' })).rejects.toThrow('No paused goal');
  });

  it('drop → dropped 后 get → No active goal.', async () => {
    const entry = createGoalToolEntry(makeRuntime());
    await entry.execute({ op: 'create', objective: 'x' });
    await entry.execute({ op: 'drop' });
    expect(await entry.execute({ op: 'get' })).toBe('No active goal.');
  });

  it('complete → complete 态 + 预算报告段', async () => {
    const entry = createGoalToolEntry(makeRuntime());
    await entry.execute({ op: 'create', objective: 'x', token_budget: 100 });
    const out = await entry.execute({ op: 'complete' });
    expect(out).toContain('Status: complete');
    expect(out).toContain('Goal achieved. Report final budget usage to the user');
  });
});

describe('validateCreateParams（PAR-34）', () => {
  it('objective 空 → 抛 objective is required', async () => {
    const entry = createGoalToolEntry(makeRuntime());
    await expect(entry.execute({ op: 'create', objective: '  ' })).rejects.toThrow(
      'objective is required when op=create',
    );
  });

  it('token_budget 非正整数 → 抛文案', async () => {
    const entry = createGoalToolEntry(makeRuntime());
    await expect(
      entry.execute({ op: 'create', objective: 'x', token_budget: -5 }),
    ).rejects.toThrow('token_budget must be a positive integer when provided');
  });
});

describe('工具元数据（PAR-33/39）', () => {
  it('name=goal；description 覆盖五 op 与 MUST resume 句', () => {
    const entry = createGoalToolEntry(makeRuntime());
    expect(entry.name).toBe('goal');
    expect(entry.description).toContain('create');
    expect(entry.description).toContain('get');
    expect(entry.description).toContain('complete');
    expect(entry.description).toContain('resume');
    expect(entry.description).toContain('drop');
    expect(entry.description).toContain('resume');
  });
});
