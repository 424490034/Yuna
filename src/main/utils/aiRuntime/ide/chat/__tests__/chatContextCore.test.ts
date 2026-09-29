import {
  BUDGET_PERSIST_MIN_EXCESS_RATIO,
  buildBudgetTrimMarker,
  compactHistoryForSend,
  computeRetainStart,
  shouldPersistBudgetTrim,
  type CompactHistoryItem,
} from '../chatContextCore';

/** 构造消息（content 为原始文本） */
const msg = (role: 'user' | 'assistant', content: string): CompactHistoryItem => ({
  role,
  content,
});

/** 构造带工具结果标记的 assistant 消息（旧 XML 协议形态，extractToolResultRanges 可解析） */
const toolMsg = (body: string): CompactHistoryItem => ({
  role: 'assistant',
  content: `<tool_result tool="read_file" success="true">${body}</tool_result>\n`,
});

/** 5 条历史：首条 assistant 为 570KB 大消息（回归 count 门槛 bug 用） */
function bigHistory(): CompactHistoryItem[] {
  return [
    msg('user', '任务开始'),
    msg('assistant', 'x'.repeat(570_000)),
    msg('user', '继续'),
    msg('assistant', '好的'),
    msg('user', '结束'),
  ];
}

/** 中小型历史：总量低于 tokenLimit 但保留尾部预算超限（force 才压缩） */
function underLimitHistory(): CompactHistoryItem[] {
  return [
    msg('user', 'a'.repeat(60_000)),
    msg('assistant', 'b'.repeat(60_000)),
    msg('user', 'c'.repeat(60_000)),
    msg('assistant', 'd'.repeat(60_000)),
    msg('user', '尾声'),
  ];
}

describe('compactHistoryForSend 三级压缩', () => {
  it('5 条消息 + 570KB assistant 消息必须触发压缩（count 门槛回归）', () => {
    const history = bigHistory();
    const result = compactHistoryForSend(history, {
      tokenLimit: 100_000,
      recentKeep: 8,
      summaryText: '历史摘要',
    });
    // 旧实现因 history.length(5) <= recentKeep(8) 直接返回 none，此处必须压缩
    expect(result.level).not.toBe('none');
    expect(result.retainedFrom).toBeDefined();
    expect(result.retainedFrom!).toBeGreaterThanOrEqual(1);
    // 首条 570KB 大消息必须被压缩区吞掉
    expect(result.retainedFrom!).toBeLessThan(5);
  });

  it('未超限历史默认不压缩（level none 且无 retainedFrom）', () => {
    const history = [
      msg('user', '你好'),
      msg('assistant', '你好！'),
      msg('user', '再见'),
    ];
    const result = compactHistoryForSend(history, {
      tokenLimit: 100_000,
      recentKeep: 8,
      summaryText: '历史摘要',
    });
    expect(result.level).toBe('none');
    expect(result.retainedFrom).toBeUndefined();
  });

  it('force=true 强制压缩未超限历史（产生 summary/fallback）', () => {
    const history = underLimitHistory();
    const result = compactHistoryForSend(history, {
      tokenLimit: 100_000,
      recentKeep: 8,
      summaryText: '历史摘要',
      force: true,
    });
    expect(result.level).toBe('summary');
    expect(result.retainedFrom).toBeDefined();
    expect(result.retainedFrom!).toBeGreaterThanOrEqual(1);
  });

  it('未超限历史 force=true 且无摘要文本时降级 fallback', () => {
    const history = underLimitHistory();
    const result = compactHistoryForSend(history, {
      tokenLimit: 100_000,
      recentKeep: 8,
      summaryText: null,
      force: true,
    });
    expect(result.level).toBe('fallback');
    expect(result.retainedFrom!).toBeGreaterThanOrEqual(1);
    expect(result.droppedMarker).toBeDefined();
  });

  it('保留尾部从 user 边界开始（前移，不拦腰截断轮次）', () => {
    // 构造：尾部预算在 assistant 处截断，其后存在 user 边界可前移
    const history: CompactHistoryItem[] = [
      msg('user', 'start'),
      msg('assistant', 'y'.repeat(200_000)),
      msg('assistant', 'w'),
      msg('assistant', 'v'),
      msg('user', 'mid'),
      msg('assistant', 'u'),
    ];
    // 直接断言 computeRetainStart 的前移结果
    const keepStart = computeRetainStart(history, 8, 100_000);
    expect(history[keepStart].role).toBe('user');
    expect(keepStart).toBe(4);
    const result = compactHistoryForSend(history, {
      tokenLimit: 100_000,
      recentKeep: 8,
      summaryText: '历史摘要',
      force: true,
    });
    if (result.level === 'summary') {
      // 保留尾部第一项（摘要之后）应为 user
      const firstRetained = result.items[1];
      expect(firstRetained.role).toBe('user');
      expect(result.retainedFrom).toBe(keepStart);
    }
  });

  it('summary 级别 retainedFrom 为原始历史中的首条保留索引且不会等于 history.length', () => {
    const history = underLimitHistory();
    const result = compactHistoryForSend(history, {
      tokenLimit: 100_000,
      recentKeep: 8,
      summaryText: '历史摘要',
      force: true,
    });
    expect(result.level).toBe('summary');
    expect(result.retainedFrom).toBeDefined();
    expect(result.retainedFrom).not.toBe(history.length);
    expect(result.retainedFrom!).toBeGreaterThan(0);
  });

  it('budget 级别不设置 retainedFrom（仅发送期裁剪），但回传 budgetTrimStart 供落库门限判定', () => {
    const history = [
      msg('user', 'a'.repeat(100_000)),
      toolMsg('r'.repeat(30_000)),
      toolMsg('r'.repeat(30_000)),
      msg('user', 'b'),
      msg('assistant', 'ok'),
    ];
    const result = compactHistoryForSend(history, {
      tokenLimit: 100_000,
      recentKeep: 8,
      toolResultBudgetTokens: 10_000,
      summaryText: null,
    });
    // 跨轮预算裁剪后达标：budget 级终点，retainedFrom 应缺省
    expect(result.level).toBe('budget');
    expect(result.retainedFrom).toBeUndefined();
    // info budgetTrimStart 必回传压缩区间首条索引：调用方据此在重度超限时决定落库
    expect(result.budgetTrimStart).toBeDefined();
    expect(result.budgetTrimStart!).toBeGreaterThan(0);
    expect(result.budgetTrimStart!).toBeLessThan(history.length);
    // info 压缩区间首条必须落在 user 边界（与 summary/fallback 同一切点语义）
    expect(history[result.budgetTrimStart!].role).toBe('user');
  });

  it('未发生裁剪时（level none）不携带 budgetTrimStart', () => {
    const result = compactHistoryForSend([msg('user', '你好'), msg('assistant', '你好！')], {
      tokenLimit: 100_000,
      recentKeep: 8,
      toolResultBudgetTokens: 10_000,
      summaryText: null,
    });
    expect(result.level).toBe('none');
    expect(result.budgetTrimStart).toBeUndefined();
  });

  it('force 压缩后结果必可解析为持久化重写（retainedFrom 合法）', () => {
    const history = underLimitHistory();
    const result = compactHistoryForSend(history, {
      tokenLimit: 100_000,
      recentKeep: 8,
      summaryText: '历史摘要',
      force: true,
    });
    expect(result.retainedFrom!).toBeGreaterThan(0);
    expect(result.retainedFrom!).toBeLessThan(history.length);
  });
});

describe('shouldPersistBudgetTrim 预算落库门限', () => {
  it('原始估算达到阈值 1.5 倍才允许落库（重度超限）', () => {
    expect(shouldPersistBudgetTrim(150_000, 100_000)).toBe(true);
    expect(shouldPersistBudgetTrim(149_999, 100_000)).toBe(false);
  });

  it('轻度超限（< 1.5 倍）拒绝落库，转 LLM 摘要保原文', () => {
    expect(shouldPersistBudgetTrim(120_000, 100_000)).toBe(false);
    expect(shouldPersistBudgetTrim(100_001, 100_000)).toBe(false);
  });

  it('门限常量为 1.5', () => {
    expect(BUDGET_PERSIST_MIN_EXCESS_RATIO).toBe(1.5);
  });
});

describe('buildBudgetTrimMarker 预算裁剪占位说明', () => {
  it('包含裁剪条数与释放量，并声明原文不可恢复', () => {
    const marker = buildBudgetTrimMarker(7, 12345);
    expect(marker).toContain('7');
    expect(marker).toContain('12345');
    expect(marker).toContain('不再保留');
  });
});
