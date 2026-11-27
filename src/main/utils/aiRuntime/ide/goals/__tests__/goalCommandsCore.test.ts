/**
 * goalCommandsCore 命令通道测试（GoalModeRuntime 宿主 mock；回复格式断言）
 */

import {
  parseGoalCommand,
  execGoalCommand,
  setGoalCommandDeps,
  GoalCommandDeps,
} from '../goalCommandsCore';
import { GoalModeState } from '../goalModeCore';

/** runtime mock（记录调用与返回序列） */
function makeRuntimeMock(opts?: {
  createError?: Error;
  stateSeq?: Array<GoalModeState | undefined>;
}) {
  const calls: string[] = [];
  let state: GoalModeState | undefined = opts?.stateSeq?.[0];
  const makeState = (id: string, status: GoalModeState['goal']['status']): GoalModeState => ({
    enabled: status === 'active',
    mode: 'active',
    goal: {
      id,
      objective: '测试目标',
      status,
      tokensUsed: 0,
      timeUsedSeconds: 0,
      createdAt: 1,
      updatedAt: 2,
    },
  });
  return {
    calls,
    runtime: {
      createGoal: async (input: { objective: string; tokenBudget?: number }) => {
        calls.push(`create:${input.objective}`);
        if (opts?.createError) {
          throw opts.createError;
        }
        state = makeState('goal-new', 'active');
        state.goal.objective = input.objective;
        state.goal.tokenBudget = input.tokenBudget;
        return state;
      },
      resumeGoal: async () => {
        calls.push('resume');
        state = makeState('goal-resumed', 'active');
        return state;
      },
      pauseGoal: async () => {
        calls.push('pause');
        const prev = state;
        state = undefined;
        return prev ?? makeState('goal-paused', 'paused');
      },
      onBudgetMutated: async (newBudget: number | undefined) => {
        calls.push(`budget:${newBudget ?? 'off'}`);
        if (state) {
          state.goal.tokenBudget = newBudget;
        }
        return state;
      },
      peekState: () => state,
    },
  };
}

/** deps mock（runtime 按线程返回） */
function makeDeps(runtime: ReturnType<typeof makeRuntimeMock>['runtime'] | null): {
  deps: GoalCommandDeps;
  started: string[];
} {
  const started: string[] = [];
  return {
    started,
    deps: {
      runtimeFor: () => runtime,
      workspaceIdFor: () => 'folder:test',
      listStates: async () => [],
      getStateById: async () => null,
      onGoalStarted: (threadId) => {
        started.push(threadId);
      },
    },
  };
}

describe('parseGoalCommand', () => {
  it('非 goal 前缀返回 null', () => {
    expect(parseGoalCommand('hello')).toBeNull();
  });

  it('裸 /goal → usage', () => {
    expect(parseGoalCommand('/goal')).toEqual({ sub: 'usage', arg: '' });
  });

  it('子命令与参数拆分', () => {
    expect(parseGoalCommand('/goal start 读文件并报告')).toEqual({
      sub: 'start',
      arg: '读文件并报告',
    });
    expect(parseGoalCommand('/goal show goal-1')).toEqual({ sub: 'show', arg: 'goal-1' });
    expect(parseGoalCommand('/goal budget 5000')).toEqual({ sub: 'budget', arg: '5000' });
  });
});

describe('execGoalCommand', () => {
  it('未接线时 start 提示框架未初始化', async () => {
    const result = await execGoalCommand('t1', 'start', 'x');
    expect(result.ok).toBe(false);
    expect(result.text).toContain('未初始化');
  });

  it('start：createGoal + onGoalStarted 派发 + 中文回复', async () => {
    const { runtime, calls } = makeRuntimeMock();
    const { deps, started } = makeDeps(runtime);
    setGoalCommandDeps(deps);
    const result = await execGoalCommand('t1', 'start', '验证登录功能 #5000');
    expect(result.ok).toBe(true);
    expect(calls[0]).toBe('create:验证登录功能');
    expect(started).toEqual(['t1']);
    expect(result.text).toContain('目标模式已开启');
    expect(result.text).toContain('5000');
  });

  it('start：已有未收口 goal → 友好冲突提示', async () => {
    const { runtime } = makeRuntimeMock({
      createError: new Error('cannot create a new goal because this session already has a goal'),
    });
    const { deps } = makeDeps(runtime);
    setGoalCommandDeps(deps);
    const result = await execGoalCommand('t1', 'start', 'x');
    expect(result.ok).toBe(false);
    expect(result.text).toContain('已有目标');
  });

  it('budget：调整预算走 onBudgetMutated，off 取消预算', async () => {
    const { runtime, calls } = makeRuntimeMock();
    const { deps } = makeDeps(runtime);
    setGoalCommandDeps(deps);
    await execGoalCommand('t1', 'start', 'x');
    const raised = await execGoalCommand('t1', 'budget', '5000');
    expect(raised.ok).toBe(true);
    expect(calls).toContain('budget:5000');
    const cleared = await execGoalCommand('t1', 'budget', 'off');
    expect(cleared.ok).toBe(true);
    expect(calls).toContain('budget:off');
  });

  it('stop：pauseGoal 调用 + 回复', async () => {
    const { runtime, calls } = makeRuntimeMock();
    const { deps } = makeDeps(runtime);
    setGoalCommandDeps(deps);
    const result = await execGoalCommand('t1', 'stop', '');
    expect(result.ok).toBe(true);
    expect(calls).toContain('pause');
  });

  it('resume：无参恢复线程 paused goal + 派发', async () => {
    const { runtime, calls } = makeRuntimeMock();
    const { deps, started } = makeDeps(runtime);
    setGoalCommandDeps(deps);
    const result = await execGoalCommand('t1', 'resume', '');
    expect(result.ok).toBe(true);
    expect(calls).toContain('resume');
    expect(started).toEqual(['t1']);
  });

  it('usage：用法提示', async () => {
    const result = await execGoalCommand('t1', 'usage', '');
    expect(result.ok).toBe(true);
    expect(result.text).toContain('/goal start');
  });
});
