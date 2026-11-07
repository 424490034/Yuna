// info continuationCore 单测：完成形态分类 / 续跑原因优先级 / 守卫链矩阵 / 上限
import {
  classifyTurnCompletion,
  evaluateContinuation,
  resolveContinuationReason,
  type ContinuationGuardContext,
  type TurnCompletionSignal,
} from '../continuationCore';

/** 构造一份「全部齐活且无可疑信号」的基线上下文，测试内按需覆盖 */
function baseContext(overrides: Partial<ContinuationGuardContext> = {}): ContinuationGuardContext {
  return {
    enabled: true,
    goalActive: false,
    isRunning: false,
    hasPendingUserInput: false,
    hasRunningAsyncJobs: false,
    hasPendingFollowUps: false,
    hasActiveSubagent: false,
    hasPendingGate: false,
    round: 0,
    maxRounds: 3,
    completion: 'text-stop',
    stepExhausted: false,
    hasUnfinishedTodo: false,
    unexpectedStop: false,
    ...overrides,
  };
}

describe('classifyTurnCompletion', () => {
  const sig = (overrides: Partial<TurnCompletionSignal>): TurnCompletionSignal => ({
    outcome: 'completed',
    finishReason: 'stop',
    hadToolCalls: false,
    assistantText: '',
    ...overrides,
  });

  it('含工具调用 → tool-loop-end', () => {
    expect(classifyTurnCompletion(sig({ hadToolCalls: true }))).toBe('tool-loop-end');
  });

  it('无工具调用但有正文 → text-stop', () => {
    expect(classifyTurnCompletion(sig({ assistantText: 'done' }))).toBe('text-stop');
  });

  it('无工具调用且无正文 → empty-stop', () => {
    expect(classifyTurnCompletion(sig({ assistantText: '   ' }))).toBe('empty-stop');
  });
});

describe('resolveContinuationReason', () => {
  it('空停优先', () => {
    expect(
      resolveContinuationReason(
        baseContext({ completion: 'empty-stop', stepExhausted: true, hasUnfinishedTodo: true }),
      ),
    ).toBe('empty-stop');
  });

  it('步数耗尽（预算）次之', () => {
    expect(
      resolveContinuationReason(
        baseContext({ completion: 'tool-loop-end', stepExhausted: true, unexpectedStop: true }),
      ),
    ).toBe('budget');
  });

  it('正文内联 edit 载荷：优先于 judge 与 todo', () => {
    expect(
      resolveContinuationReason(
        baseContext({ hasInlineEditPayload: true, unexpectedStop: true, hasUnfinishedTodo: true }),
      ),
    ).toBe('inline-edit');
  });

  it('judge 判定意外停再次之', () => {
    expect(
      resolveContinuationReason(baseContext({ unexpectedStop: true, hasUnfinishedTodo: true })),
    ).toBe('unexpected-stop');
  });

  it('未完成 todo 兜底', () => {
    expect(resolveContinuationReason(baseContext({ hasUnfinishedTodo: true }))).toBe(
      'unfinished-todo',
    );
  });

  it('传输截断信号最高优先（自愈：高于空停/预算/judge/todo）', () => {
    expect(
      resolveContinuationReason(
        baseContext({
          transportTruncated: true,
          completion: 'empty-stop',
          stepExhausted: true,
          hasInlineEditPayload: true,
          unexpectedStop: true,
          hasUnfinishedTodo: true,
        }),
      ),
    ).toBe('transport-truncated');
  });

  it('pause_turn 优先于 empty-stop / 预算 / judge / todo', () => {
    expect(
      resolveContinuationReason(
        baseContext({
          rawFinishReason: 'pause_turn',
          completion: 'empty-stop',
          stepExhausted: true,
          hasInlineEditPayload: true,
          unexpectedStop: true,
          hasUnfinishedTodo: true,
        }),
      ),
    ).toBe('paused-turn');
  });

  it('pause_turn 仍让位于传输截断', () => {
    expect(
      resolveContinuationReason(
        baseContext({ transportTruncated: true, rawFinishReason: 'pause_turn' }),
      ),
    ).toBe('transport-truncated');
  });

  it('无任何信号 → 无原因', () => {
    expect(resolveContinuationReason(baseContext())).toBeUndefined();
  });
});

describe('evaluateContinuation 守卫链', () => {
  it('开关关闭 → 不续跑', () => {
    expect(evaluateContinuation(baseContext({ enabled: false, hasUnfinishedTodo: true })).continue).toBe(
      false,
    );
  });

  it('Goal active → 不续跑（走 goal 路径）', () => {
    expect(evaluateContinuation(baseContext({ goalActive: true, hasUnfinishedTodo: true })).continue).toBe(
      false,
    );
  });

  it('运行中 / pending 输入 / 后台任务 / 后续轮 / 子代理 / 交互门 任一命中 → 不续跑', () => {
    const blockers: Partial<ContinuationGuardContext>[] = [
      { isRunning: true },
      { hasPendingUserInput: true },
      { hasRunningAsyncJobs: true },
      { hasPendingFollowUps: true },
      { hasActiveSubagent: true },
      { hasPendingGate: true },
    ];
    for (const blocker of blockers) {
      expect(
        evaluateContinuation(baseContext({ ...blocker, hasUnfinishedTodo: true })).continue,
      ).toBe(false);
    }
  });

  it('达上限 → 不续跑', () => {
    expect(
      evaluateContinuation(baseContext({ round: 3, maxRounds: 3, hasUnfinishedTodo: true })).continue,
    ).toBe(false);
  });

  it('存在未完成 todo 且齐活未达上限 → 续跑（unfinished-todo）', () => {
    const decision = evaluateContinuation(baseContext({ hasUnfinishedTodo: true }));
    expect(decision).toEqual({ continue: true, reason: 'unfinished-todo' });
  });

  it('empty-stop 齐活 → 续跑（empty-stop）', () => {
    expect(evaluateContinuation(baseContext({ completion: 'empty-stop' }))).toEqual({
      continue: true,
      reason: 'empty-stop',
    });
  });

  it('无任何未完成信号 → 不续跑', () => {
    expect(evaluateContinuation(baseContext()).continue).toBe(false);
  });
});
