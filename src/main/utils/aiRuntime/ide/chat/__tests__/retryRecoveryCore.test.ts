/**
 * retryRecoveryCore 测试 — 恢复标记与重建过滤 / 流停续跑预算
 */
import {
  TEXT_STREAM_STALL_MAX,
  THINKING_STREAM_STALL_MAX,
  buildRetryPlan,
  canContinueStreamStall,
  classifyStreamStallKind,
  createStreamStallBudget,
  filterRetryRecoveredEntries,
  markRetryRecovered,
  pruneTerminalFailure,
  recordStreamStallContinue,
  resetStreamStallBudget,
  type RetryErrorEntry,
  type RetryTurnEntry,
} from '../retryRecoveryCore';

describe('markRetryRecovered / filterRetryRecoveredEntries', () => {
  const entries: RetryErrorEntry[] = [
    { id: 'm1' },
    { id: 'err1' },
    { id: 'm2' },
    { id: 'err2' },
  ];

  it('成功时为链中错误条目逐一落标记', () => {
    const marked = markRetryRecovered(entries, ['err1', 'err2'], {
      status: 'recovered',
      kind: 'model',
      attempt: 2,
      note: 'rate-limited; switched model; retried',
      supersededBy: 'm3',
    });
    expect(marked[1].retryRecovery).toMatchObject({ status: 'recovered', attempt: 2 });
    expect(marked[3].retryRecovery?.supersededBy).toBe('m3');
    // info 非错误条目不被触碰（保持原引用）
    expect(marked[0]).toBe(entries[0]);
  });

  it('无错误条目时返回浅拷贝', () => {
    const copy = markRetryRecovered(entries, [], {
      status: 'recovered',
      kind: 'plain',
      attempt: 1,
      note: 'x',
    });
    expect(copy).not.toBe(entries);
    expect(copy).toEqual(entries);
  });

  it('重建上下文时过滤已恢复错误条目（展示转写仍保留）', () => {
    const marked = markRetryRecovered(entries, ['err1'], {
      status: 'recovered',
      kind: 'wait',
      attempt: 1,
      note: 'waited; retried',
    });
    const forLlm = filterRetryRecoveredEntries(marked);
    expect(forLlm.map((e) => e.id)).toEqual(['m1', 'm2', 'err2']);
    // info 展示转写保留全部条目
    expect(marked).toHaveLength(4);
  });

  it('superseded 状态同样被过滤', () => {
    const marked = markRetryRecovered(entries, ['err2'], {
      status: 'superseded',
      kind: 'plain',
      attempt: 1,
      note: 'error became moot',
    });
    expect(filterRetryRecoveredEntries(marked).map((e) => e.id)).toEqual(['m1', 'err1', 'm2']);
  });
});

describe('流停续跑预算', () => {
  it('文本流停上限 3 次、思考-only 上限 1 次', () => {
    expect(TEXT_STREAM_STALL_MAX).toBe(3);
    expect(THINKING_STREAM_STALL_MAX).toBe(1);
  });

  it('文本流停连续续跑 3 次后阻断', () => {
    const budget = createStreamStallBudget();
    expect(canContinueStreamStall(budget, 'text')).toBe(true);
    recordStreamStallContinue(budget, 'text');
    recordStreamStallContinue(budget, 'text');
    recordStreamStallContinue(budget, 'text');
    expect(canContinueStreamStall(budget, 'text')).toBe(false);
  });

  it('思考-only 流停续跑 1 次后阻断', () => {
    const budget = createStreamStallBudget();
    recordStreamStallContinue(budget, 'thinking');
    expect(canContinueStreamStall(budget, 'thinking')).toBe(false);
  });

  it('两类计数相互独立', () => {
    const budget = createStreamStallBudget();
    recordStreamStallContinue(budget, 'thinking');
    expect(canContinueStreamStall(budget, 'text')).toBe(true);
  });

  it('新 prompt 清零', () => {
    const budget = createStreamStallBudget();
    recordStreamStallContinue(budget, 'text');
    recordStreamStallContinue(budget, 'thinking');
    resetStreamStallBudget(budget);
    expect(budget).toEqual({ text: 0, thinking: 0 });
  });
});

describe('classifyStreamStallKind', () => {
  it('已渲染文本或已发起工具调用判为 text', () => {
    expect(classifyStreamStallKind(true, false)).toBe('text');
    expect(classifyStreamStallKind(false, true)).toBe('text');
  });

  it('仅思考/空白产出判为 thinking', () => {
    expect(classifyStreamStallKind(false, false)).toBe('thinking');
  });
});

describe('pruneTerminalFailure / buildRetryPlan 失败尾裁剪', () => {
  /** 失败尾：assistant 错误落库后跟合成 tool result */
  const failedEntries: RetryTurnEntry[] = [
    { role: 'user', content: '请修改文件' },
    { role: 'assistant', stopReason: 'error', toolCalls: [{ toolCallId: 'call_1' }] },
    { role: 'tool', toolCallId: 'call_1', status: 'error' },
  ];

  it('失败 assistant 尾连同合成 tool result 整体删除', () => {
    const result = pruneTerminalFailure(failedEntries);
    expect(result.pruned).toBe(true);
    expect(result.entries).toEqual([failedEntries[0]]);
    expect(result.removedToolCallIds).toEqual(['call_1']);
  });

  it('健康完成尾不删除', () => {
    const healthy: RetryTurnEntry[] = [
      { role: 'user', content: '请修改文件' },
      { role: 'assistant', stopReason: 'stop', toolCalls: [{ toolCallId: 'call_1' }] },
      { role: 'tool', toolCallId: 'call_1', status: 'completed' },
    ];
    const result = pruneTerminalFailure(healthy);
    expect(result.pruned).toBe(false);
    expect(result.entries).toEqual(healthy);
    expect(result.removedToolCallIds).toEqual([]);
  });

  it('aborted 尾同样按失败裁剪', () => {
    const aborted: RetryTurnEntry[] = [
      { role: 'user', content: '问题' },
      { role: 'assistant', stopReason: 'aborted', toolCalls: [{ toolCallId: 'call_9' }] },
      { role: 'tool', toolCallId: 'call_9', status: 'error' },
    ];
    const result = pruneTerminalFailure(aborted);
    expect(result.pruned).toBe(true);
    expect(result.entries).toEqual([aborted[0]]);
  });

  it('尾部非工具条目不会被误删（async-result 折叠场景）', () => {
    const withAsync: RetryTurnEntry[] = [
      { role: 'user', content: '问题' },
      { role: 'assistant', stopReason: 'aborted', toolCalls: [{ toolCallId: 'call_9' }] },
      { role: 'tool', toolCallId: 'call_9', status: 'error' },
      { role: 'custom', content: 'async-result: 后台任务完成' },
    ];
    const plan = buildRetryPlan(withAsync, { replayTools: false });
    expect(plan.replayToolsAllowed).toBe(false);
    expect(plan.replayToolCallIds).toEqual([]);
    expect(plan.requestContext.some((entry) => entry.content === 'async-result: 后台任务完成')).toBe(
      true,
    );
  });

  it('replayTools=false 清空重放调用并裁剪失败尾', () => {
    const plan = buildRetryPlan(failedEntries, { replayTools: false });
    expect(plan.replayToolsAllowed).toBe(false);
    expect(plan.replayToolCallIds).toEqual([]);
    expect(plan.pruned).toBe(true);
    expect(plan.requestContext).toEqual([failedEntries[0]]);
  });

  it('replayTools=true 返回被中断调用的 id', () => {
    const plan = buildRetryPlan(failedEntries, { replayTools: true });
    expect(plan.replayToolsAllowed).toBe(true);
    expect(plan.replayToolCallIds).toEqual(['call_1']);
    expect(plan.pruned).toBe(false);
  });

  it('多调用失败尾连同全部合成结果整体删除且清空重放集合', () => {
    const multi: RetryTurnEntry[] = [
      { role: 'user', content: '并行修改两个文件' },
      {
        role: 'assistant',
        status: 'failed',
        toolCalls: [{ toolCallId: 'call_a' }, { toolCallId: 'call_b' }],
      },
      { role: 'tool', toolCallId: 'call_a', status: 'error' },
      { role: 'tool', toolCallId: 'call_b', status: 'error' },
    ];
    const plan = buildRetryPlan(multi, { replayTools: false });
    expect(plan.pruned).toBe(true);
    expect(plan.requestContext).toEqual([multi[0]]);
    expect(plan.replayToolCallIds).toEqual([]);
    expect(plan.replayToolsAllowed).toBe(false);
  });

  it('尾部健康完成轮不受失败尾裁剪影响', () => {
    const healthy: RetryTurnEntry[] = [
      { role: 'user', content: '读一下文件' },
      { role: 'assistant', status: 'completed', toolCalls: [{ toolCallId: 'call_ok' }] },
      { role: 'tool', toolCallId: 'call_ok', status: 'completed' },
    ];
    const plan = buildRetryPlan(healthy, { replayTools: false });
    expect(plan.pruned).toBe(false);
    expect(plan.requestContext).toEqual(healthy);
  });
});
