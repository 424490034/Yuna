/**
 * retryRecoveryCore 测试 — 恢复标记与重建过滤 / 流停续跑预算
 */
import {
  TEXT_STREAM_STALL_MAX,
  THINKING_STREAM_STALL_MAX,
  canContinueStreamStall,
  classifyStreamStallKind,
  createStreamStallBudget,
  filterRetryRecoveredEntries,
  markRetryRecovered,
  recordStreamStallContinue,
  resetStreamStallBudget,
  type RetryErrorEntry,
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
