/**
 * agentLoopCore 测试 — 无步数上限续跑判定 / 防御边界 / 截断残留占位 / 轮末续跑意图
 */
import {
  buildResidualToolCallPlaceholders,
  classifyResidualToolCallSkip,
  createAgentLoopStopCondition,
  isAgentLoopDeadlineExceeded,
  isRunnableTurnStop,
  resolveAgentLoopContinuation,
  resolveTurnEndWillContinue,
  RUNNABLE_TURN_STOP_REASONS,
} from '../agentLoopCore';

describe('isAgentLoopDeadlineExceeded', () => {
  it('未设置 deadline 时机门恒不触发', () => {
    expect(isAgentLoopDeadlineExceeded({})).toBe(false);
    expect(isAgentLoopDeadlineExceeded({ deadlineAt: undefined, now: Date.now() + 1e9 })).toBe(false);
  });

  it('now 未达 deadline 时为 false，达到即 true', () => {
    const now = 1_000;
    expect(isAgentLoopDeadlineExceeded({ deadlineAt: 2_000, now })).toBe(false);
    expect(isAgentLoopDeadlineExceeded({ deadlineAt: 2_000, now: 2_000 })).toBe(true);
    expect(isAgentLoopDeadlineExceeded({ deadlineAt: 2_000, now: 2_001 })).toBe(true);
  });
});

describe('createAgentLoopStopCondition', () => {
  it('无兜底预算且未超 deadline 时不停止（无步数上限）', () => {
    const stop = createAgentLoopStopCondition({});
    expect(stop({ steps: [{}, {}, {}, {}, {}, {}, {}, {}, {}, {}] })).toBe(false);
    expect(stop({ steps: [] })).toBe(false);
  });

  it('deadline 超过时停止', () => {
    const stop = createAgentLoopStopCondition({ deadlineAt: 5_000, now: () => 5_001 });
    expect(stop({ steps: [] })).toBe(true);
  });

  it('显式兜底预算达到步数即停止（步数门收缩为兜底路径）', () => {
    const stop = createAgentLoopStopCondition({ fallbackMaxSteps: 3, now: () => 0 });
    expect(stop({ steps: [{}, {}] })).toBe(false);
    expect(stop({ steps: [{}, {}, {}] })).toBe(true);
    expect(stop({ steps: [{}, {}, {}, {}] })).toBe(true);
  });

  it('兜底预算未设置（Infinity/undefined）时步数不封顶', () => {
    const unlimited = createAgentLoopStopCondition({ fallbackMaxSteps: Number.POSITIVE_INFINITY, now: () => 0 });
    expect(unlimited({ steps: new Array(100).fill({}) })).toBe(false);
  });

  it('外部熔断谓词为真即停止（预算类实时熔断）', () => {
    let exhausted = false;
    const stop = createAgentLoopStopCondition({ extraStop: () => exhausted, now: () => 0 });
    expect(stop({ steps: [{}] })).toBe(false);
    exhausted = true;
    expect(stop({ steps: [{}] })).toBe(true);
  });

  it('外部熔断谓词优先于步数门（未配置步数上限同样生效）', () => {
    const stop = createAgentLoopStopCondition({ extraStop: () => true, now: () => 0 });
    expect(stop({ steps: [] })).toBe(true);
  });
});

describe('isRunnableTurnStop', () => {
  it('tool-calls 与 stop 视为可续跑停止原因', () => {
    for (const reason of RUNNABLE_TURN_STOP_REASONS) {
      expect(isRunnableTurnStop(reason)).toBe(true);
    }
  });

  it('length 与未知原因不可续跑', () => {
    expect(isRunnableTurnStop('length')).toBe(false);
    expect(isRunnableTurnStop('error')).toBe(false);
    expect(isRunnableTurnStop(undefined)).toBe(false);
  });
});

describe('classifyResidualToolCallSkip', () => {
  it('deadline 已过优先标记 aborted', () => {
    expect(classifyResidualToolCallSkip({ deadlinePassed: true, finishReason: 'length' })).toBe('aborted');
    expect(classifyResidualToolCallSkip({ deadlinePassed: true, finishReason: 'tool-calls' })).toBe('aborted');
  });

  it('length 截断标记 length', () => {
    expect(classifyResidualToolCallSkip({ deadlinePassed: false, finishReason: 'length' })).toBe('length');
  });

  it('其余非可续跑停止标记 skipped', () => {
    expect(classifyResidualToolCallSkip({ deadlinePassed: false, finishReason: 'error' })).toBe('skipped');
    expect(classifyResidualToolCallSkip({ deadlinePassed: false, finishReason: undefined })).toBe('skipped');
  });
});

describe('buildResidualToolCallPlaceholders', () => {
  it('为每个残留调用生成占位结果且永不携带执行输出', () => {
    const placeholders = buildResidualToolCallPlaceholders({
      calls: [
        { toolCallId: 'c1', toolName: 'read_file' },
        { toolCallId: 'c2', toolName: 'edit_file' },
      ],
      skipReason: 'length',
    });
    expect(placeholders).toHaveLength(2);
    expect(placeholders[0]).toMatchObject({
      toolCallId: 'c1',
      toolName: 'read_file',
      skipReason: 'length',
    });
    expect(placeholders[0].resultText.length).toBeGreaterThan(0);
    expect(placeholders[1].skipReason).toBe('length');
  });

  it('deadline 场景占位标记 aborted 且文案区分', () => {
    const [placeholder] = buildResidualToolCallPlaceholders({
      calls: [{ toolCallId: 'c1', toolName: 'bash' }],
      skipReason: 'length',
      deadlinePassed: true,
    });
    expect(placeholder.skipReason).toBe('aborted');
    const [normal] = buildResidualToolCallPlaceholders({
      calls: [{ toolCallId: 'c1', toolName: 'bash' }],
      skipReason: 'length',
    });
    expect(placeholder.resultText).not.toEqual(normal.resultText);
  });

  it('skipped 场景生成 skipped 占位', () => {
    const [placeholder] = buildResidualToolCallPlaceholders({
      calls: [{ toolCallId: 'c9', toolName: 'grep' }],
      skipReason: 'skipped',
    });
    expect(placeholder.skipReason).toBe('skipped');
  });
});

describe('resolveAgentLoopContinuation', () => {
  it('可续跑停止且有工具调用即继续（无步数计数上限）', () => {
    const decision = resolveAgentLoopContinuation({
      lastStepFinishReason: 'tool-calls',
      lastStepToolCallCount: 2,
      deadlinePassed: false,
    });
    expect(decision.hasMoreToolCalls).toBe(true);
    expect(decision.residualSkipReason).toBeUndefined();
  });

  it('可续跑停止但无工具调用即收尾', () => {
    const decision = resolveAgentLoopContinuation({
      lastStepFinishReason: 'stop',
      lastStepToolCallCount: 0,
      deadlinePassed: false,
    });
    expect(decision.hasMoreToolCalls).toBe(false);
  });

  it('deadline 已过时即便有工具调用也收尾', () => {
    const decision = resolveAgentLoopContinuation({
      lastStepFinishReason: 'tool-calls',
      lastStepToolCallCount: 3,
      deadlinePassed: true,
    });
    expect(decision.hasMoreToolCalls).toBe(false);
    expect(decision.residualSkipReason).toBe('aborted');
  });

  it('length 截断不可直接续跑：残留调用打 length 占位且重采样继续', () => {
    const decision = resolveAgentLoopContinuation({
      lastStepFinishReason: 'length',
      lastStepToolCallCount: 1,
      deadlinePassed: false,
    });
    expect(decision.hasMoreToolCalls).toBe(true);
    expect(decision.residualSkipReason).toBe('length');
  });

  it('length 截断遇 deadline 时不再续跑', () => {
    const decision = resolveAgentLoopContinuation({
      lastStepFinishReason: 'length',
      lastStepToolCallCount: 1,
      deadlinePassed: true,
    });
    expect(decision.hasMoreToolCalls).toBe(false);
    expect(decision.residualSkipReason).toBe('aborted');
  });

  it('无工具调用的非可续跑停止直接收尾', () => {
    const decision = resolveAgentLoopContinuation({
      lastStepFinishReason: 'length',
      lastStepToolCallCount: 0,
      deadlinePassed: false,
    });
    expect(decision.hasMoreToolCalls).toBe(false);
    expect(decision.residualSkipReason).toBeUndefined();
  });
});

describe('resolveTurnEndWillContinue', () => {
  it('有续跑意图且未超 deadline 时外发 true', () => {
    expect(resolveTurnEndWillContinue({ hasMoreToolCalls: true, deadlineExceeded: false })).toBe(true);
  });

  it('无续跑意图或已超 deadline 时外发 false', () => {
    expect(resolveTurnEndWillContinue({ hasMoreToolCalls: false, deadlineExceeded: false })).toBe(false);
    expect(resolveTurnEndWillContinue({ hasMoreToolCalls: true, deadlineExceeded: true })).toBe(false);
  });
});
