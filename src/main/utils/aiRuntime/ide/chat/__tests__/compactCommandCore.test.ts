import {
  buildCompactionSummaryMessage,
  collectCompactedTaskCallIds,
  countCompactableConversationMessages,
  describeCompactionFallbackReason,
  hasCompactableRealMessages,
  hasNoMessagesSinceCompaction,
  isCompactCommandText,
  isRetainedFromValid,
  resolveCompactionNoOpMessage,
  rewriteCompactedHistory,
  stripKeptTailUsageAnchors,
  withCompactionTaskAnchors,
} from '../compactCommandCore';

describe('isCompactCommandText /compact 命令识别', () => {
  it('精确匹配 /compact', () => {
    expect(isCompactCommandText('/compact')).toBe(true);
  });

  it('匹配后随空白的 /compact', () => {
    expect(isCompactCommandText('/compact ')).toBe(true);
    expect(isCompactCommandText('/compact  ')).toBe(true);
    expect(isCompactCommandText('  /compact')).toBe(true);
  });

  it('匹配带 mode/focus 参数的 /compact', () => {
    expect(isCompactCommandText('/compact soft')).toBe(true);
    expect(isCompactCommandText('/compact remote 保留接口')).toBe(true);
  });

  it('不匹配 /compaction /compact-x 等派生词', () => {
    expect(isCompactCommandText('/compaction')).toBe(false);
    expect(isCompactCommandText('/compact-x')).toBe(false);
    expect(isCompactCommandText('/compact-force')).toBe(false);
  });

  it('不匹配普通文本与其它斜杠命令', () => {
    expect(isCompactCommandText('帮我压缩一下上下文')).toBe(false);
    expect(isCompactCommandText('/goal start')).toBe(false);
    expect(isCompactCommandText('')).toBe(false);
    expect(isCompactCommandText('compact')).toBe(false);
  });
});

describe('isRetainedFromValid / rewriteCompactedHistory 持久化重写', () => {
  const createId = (role: 'user' | 'assistant'): string => `${role}-${Math.random()}`;

  it('合法 retainedFrom 通过校验', () => {
    expect(isRetainedFromValid(1, 5)).toBe(true);
    expect(isRetainedFromValid(4, 5)).toBe(true);
  });

  it('越界 retainedFrom 拒绝（0 与 >= length）', () => {
    expect(isRetainedFromValid(0, 5)).toBe(false);
    expect(isRetainedFromValid(5, 5)).toBe(false);
    expect(isRetainedFromValid(6, 5)).toBe(false);
    expect(isRetainedFromValid(1, 1)).toBe(false);
  });

  it('重写为 [摘要消息, ...保留尾部]，首条 role 恒为 user', () => {
    const prev = [
      { id: 'u1', role: 'user' as const, content: '旧消息1' },
      { id: 'a1', role: 'assistant' as const, content: '旧消息2' },
      { id: 'u2', role: 'user' as const, content: '保留消息1' },
      { id: 'a2', role: 'assistant' as const, content: '保留消息2' },
    ];
    const rewritten = rewriteCompactedHistory(prev, 2, '压缩摘要', createId);
    expect(rewritten).not.toBeNull();
    expect(rewritten).toHaveLength(3);
    expect(rewritten![0].role).toBe('user');
    expect(rewritten![0].content).toBe('压缩摘要');
    expect(rewritten![1].content).toBe('保留消息1');
    expect(rewritten![2].content).toBe('保留消息2');
  });

  it('非法 retainedFrom 返回 null（调用方 no-op）', () => {
    const prev = [{ id: 'u1', role: 'user' as const, content: 'x' }];
    expect(rewriteCompactedHistory(prev, 0, '摘要', createId)).toBeNull();
    expect(rewriteCompactedHistory(prev, 1, '摘要', createId)).toBeNull();
  });

  it('buildCompactionSummaryMessage 构建摘要首条消息', () => {
    const summary = buildCompactionSummaryMessage('摘要内容', createId);
    expect(summary.role).toBe('user');
    expect(summary.content).toBe('摘要内容');
    expect(summary.id).toMatch(/^assistant-/);
  });

  it('透传压缩提示 meta（渲染层系统卡片数据源）', () => {
    const meta = {
      level: 'summary' as const,
      compressedCount: 2,
      keptCount: 2,
      freedTokens: 1234,
      at: 1700000000000,
    };
    const rewritten = rewriteCompactedHistory(
      [
        { id: 'u1', role: 'user' as const, content: 'a' },
        { id: 'a1', role: 'assistant' as const, content: 'b' },
        { id: 'u2', role: 'user' as const, content: 'c' },
        { id: 'a2', role: 'assistant' as const, content: 'd' },
      ],
      2,
      '摘要',
      createId,
      meta,
    );
    expect(rewritten).not.toBeNull();
    const first = rewritten![0];
    const second = rewritten![1];
    expect('meta' in first ? first.meta : undefined).toEqual({ compaction: meta });
    // info 保留尾部不带 meta
    expect('meta' in second ? second.meta : undefined).toBeUndefined();
  });

  it('未传 meta 时不注入 meta 字段', () => {
    const summary = buildCompactionSummaryMessage('摘要内容', createId);
    expect(summary.meta).toBeUndefined();
  });

  it('budget 级别落库：占位消息携带 level=budget 元数据（原文不可恢复语义）', () => {
    const meta = {
      level: 'budget' as const,
      compressedCount: 4,
      keptCount: 2,
      freedTokens: 88_000,
      at: 1700000000000,
    };
    const rewritten = rewriteCompactedHistory(
      [
        { id: 'u1', role: 'user' as const, content: '旧1' },
        { id: 'a1', role: 'assistant' as const, content: '旧2' },
        { id: 'a2', role: 'assistant' as const, content: '旧3' },
        { id: 'a3', role: 'assistant' as const, content: '旧4' },
        { id: 'u2', role: 'user' as const, content: '保留1' },
        { id: 'a4', role: 'assistant' as const, content: '保留2' },
      ],
      4,
      '[CONTEXT BUDGET TRIM] ...',
      createId,
      meta,
    );
    expect(rewritten).not.toBeNull();
    expect(rewritten).toHaveLength(3);
    const first = rewritten![0];
    // info 首条为占位消息：原文区被丢弃，渲染层据此渲染系统提示卡
    expect(first.role).toBe('user');
    expect(first.content).toBe('[CONTEXT BUDGET TRIM] ...');
    expect('meta' in first ? first.meta : undefined).toEqual({ compaction: meta });
    expect(rewritten![1].content).toBe('保留1');
    expect(rewritten![2].content).toBe('保留2');
  });

  it('budget 级别同样受 retainedFrom 越界校验保护', () => {
    const prev = [
      { id: 'u1', role: 'user' as const, content: 'a' },
      { id: 'a1', role: 'assistant' as const, content: 'b' },
    ];
    expect(rewriteCompactedHistory(prev, 0, '占位', createId)).toBeNull();
    expect(rewriteCompactedHistory(prev, 2, '占位', createId)).toBeNull();
  });
});

/** 构造含 TaskCreate 工具块的结构化 assistant 消息 */
function structuredAssistant(toolUseId: string): string {
  return JSON.stringify({
    _asyncAssistant: 1,
    v: 1,
    parts: [
      { type: 'text', text: '派发任务' },
      {
        type: 'tool',
        toolUseId,
        name: 'TaskCreate',
        args: { prompt: 'p' },
        result: '',
        success: true,
      },
    ],
  });
}

describe('collectCompactedTaskCallIds 压缩区间卡片锚点收集', () => {
  it('收集被压缩区间内结构化消息的 TaskCreate 工具调用 id', () => {
    const prev = [
      { id: 'u1', role: 'user' as const, content: 'Q' },
      { id: 'a1', role: 'assistant' as const, content: structuredAssistant('call-1') },
      { id: 'a2', role: 'assistant' as const, content: structuredAssistant('call-2') },
      { id: 'a3', role: 'assistant' as const, content: structuredAssistant('call-3') },
    ];
    // 只压缩前 3 条：call-1 / call-2 位于压缩区间，call-3 保留原文
    expect(collectCompactedTaskCallIds(prev, 3)).toEqual(['call-1', 'call-2']);
  });

  it('保留区间的锚点不收集（渲染层仍能从原消息直接解析）', () => {
    const prev = [
      { id: 'u1', role: 'user' as const, content: 'Q' },
      { id: 'a1', role: 'assistant' as const, content: structuredAssistant('call-1') },
    ];
    expect(collectCompactedTaskCallIds(prev, 1)).toEqual([]);
  });

  it('重复 toolUseId 去重', () => {
    const prev = [
      { id: 'a1', role: 'assistant' as const, content: structuredAssistant('call-1') },
      { id: 'a2', role: 'assistant' as const, content: structuredAssistant('call-1') },
      { id: 'a3', role: 'assistant' as const, content: structuredAssistant('call-2') },
    ];
    expect(collectCompactedTaskCallIds(prev, 3)).toEqual(['call-1', 'call-2']);
  });

  it('二次压缩：上一轮摘要消息携带的锚点继续传递', () => {
    const prev = [
      {
        id: 'a0',
        role: 'user' as const,
        content: '[历史摘要]',
        meta: { compaction: { level: 'summary' as const, anchoredTaskCallIds: ['call-old'] } },
      },
      { id: 'a1', role: 'assistant' as const, content: structuredAssistant('call-new') },
    ];
    expect(collectCompactedTaskCallIds(prev, 2)).toEqual(['call-old', 'call-new']);
  });

  it('非结构化内容与非法 JSON 不产生锚点', () => {
    const prev = [
      { id: 'a1', role: 'assistant' as const, content: '普通回复 TaskCreate' },
      { id: 'a2', role: 'assistant' as const, content: '{"_asyncAssistant":1,"broken' },
    ];
    expect(collectCompactedTaskCallIds(prev, 2)).toEqual([]);
  });

  it('retainedFrom 越界时按空区间处理，不抛错', () => {
    const prev = [{ id: 'a1', role: 'assistant' as const, content: structuredAssistant('call-1') }];
    expect(collectCompactedTaskCallIds(prev, 0)).toEqual([]);
    expect(collectCompactedTaskCallIds(prev, 99)).toEqual(['call-1']);
  });
});

describe('withCompactionTaskAnchors 锚点并入压缩提示元数据', () => {
  const baseMeta = {
    level: 'summary' as const,
    compressedCount: 2,
    keptCount: 2,
    at: 1700000000000,
  };

  it('有锚点时并入 meta', () => {
    const prev = [
      { id: 'a1', role: 'assistant' as const, content: structuredAssistant('call-1') },
      { id: 'u1', role: 'user' as const, content: 'Q' },
      { id: 'a2', role: 'assistant' as const, content: '回复' },
    ];
    expect(withCompactionTaskAnchors(baseMeta, prev, 2)).toEqual({
      ...baseMeta,
      anchoredTaskCallIds: ['call-1'],
    });
  });

  it('无锚点时原样返回（不写入空数组字段）', () => {
    const prev = [
      { id: 'u1', role: 'user' as const, content: 'Q' },
      { id: 'u2', role: 'user' as const, content: 'Q2' },
      { id: 'a2', role: 'assistant' as const, content: '回复' },
    ];
    expect(withCompactionTaskAnchors(baseMeta, prev, 2)).toBe(baseMeta);
  });

  it('锚点随摘要消息落库：rewriteCompactedHistory 输出携带 anchoredTaskCallIds', () => {
    const createId = (role: 'user' | 'assistant'): string => `${role}-1`;
    const prev = [
      { id: 'u1', role: 'user' as const, content: 'Q' },
      { id: 'a1', role: 'assistant' as const, content: structuredAssistant('call-1') },
      { id: 'u2', role: 'user' as const, content: '保留' },
      { id: 'a2', role: 'assistant' as const, content: '回复' },
    ];
    const meta = withCompactionTaskAnchors(baseMeta, prev, 2);
    const rewritten = rewriteCompactedHistory(prev, 2, '摘要', createId, meta);
    const first = rewritten![0];
    expect('meta' in first ? first.meta?.compaction.anchoredTaskCallIds : undefined).toEqual(['call-1']);
  });
});

describe('stripKeptTailUsageAnchors 保留区 usage 锚剥离', () => {
  /** 锚形状构造（与落库消息 usage 字段一致） */
  const anchor = { inputTokens: 47_000, cacheReadTokens: 0, cacheWriteTokens: 0 };

  it('保留区消息的 usage 锚被剥离（压缩后旧锚失效，防反复触发压缩）', () => {
    const kept = [
      { id: 'u1', role: 'user' as const, content: 'Q1' },
      { id: 'a1', role: 'assistant' as const, content: 'A1', usage: anchor },
      { id: 'a2', role: 'assistant' as const, content: 'A2' },
    ];
    const stripped = stripKeptTailUsageAnchors(kept);
    // info 原 input 不被修改（纯函数）
    expect(stripped).not.toBe(kept);
    expect(kept[1].usage).toEqual(anchor);
    expect(stripped[0].usage).toBeUndefined();
    // info 有锚的条目被替换为无锚副本，其余条目保持原引用
    expect(stripped[1]).not.toBe(kept[1]);
    expect(stripped[1].usage).toBeUndefined();
    expect(stripped[2]).toBe(kept[2]);
  });

  it('无锚历史原样返回（不产生新数组）', () => {
    const kept = [
      { id: 'u1', role: 'user' as const, content: 'Q1' },
      { id: 'a1', role: 'assistant' as const, content: 'A1' },
    ];
    expect(stripKeptTailUsageAnchors(kept)).toBe(kept);
  });
});

describe('hasCompactableRealMessages 压缩幂等门禁', () => {
  it('压缩区间全是真实消息：可压缩', () => {
    const prev = [
      { id: 'u1', role: 'user' as const, content: 'Q1' },
      { id: 'a1', role: 'assistant' as const, content: 'A1' },
      { id: 'u2', role: 'user' as const, content: 'Q2' },
    ];
    expect(hasCompactableRealMessages(prev, 3)).toBe(true);
  });

  it('压缩区间含部分真实消息：可压缩', () => {
    const prev = [
      { id: 'card1', role: 'user' as const, content: '[旧摘要]', meta: { compaction: { level: 'summary' as const, compressedCount: 1, keptCount: 1, at: 1 } } },
      { id: 'u1', role: 'user' as const, content: 'Q1' },
      { id: 'u2', role: 'user' as const, content: 'Q2' },
    ];
    expect(hasCompactableRealMessages(prev, 3)).toBe(true);
  });

  it('压缩区间只有压缩卡（无真实消息）：不可压缩（幂等，防重试堆叠卡片）', () => {
    const prev = [
      { id: 'card1', role: 'user' as const, content: '[旧摘要]', meta: { compaction: { level: 'summary' as const, compressedCount: 1, keptCount: 1, at: 1 } } },
      { id: 'card2', role: 'user' as const, content: '[更旧摘要]', meta: { compaction: { level: 'fallback' as const, compressedCount: 0, keptCount: 0, at: 2 } } },
      { id: 'u1', role: 'user' as const, content: '保留消息' },
    ];
    expect(hasCompactableRealMessages(prev, 2)).toBe(false);
  });

  it('压缩区间为空（retainedFrom=0）：不可压缩', () => {
    const prev = [{ id: 'u1', role: 'user' as const, content: 'Q' }];
    expect(hasCompactableRealMessages(prev, 0)).toBe(false);
  });

  it('旧卡片消息被真实消息夹在中间：区间仍可压缩', () => {
    const prev = [
      { id: 'u1', role: 'user' as const, content: 'Q1' },
      { id: 'card1', role: 'user' as const, content: '[旧摘要]', meta: { compaction: { level: 'summary' as const, compressedCount: 1, keptCount: 1, at: 1 } } },
      { id: 'u2', role: 'user' as const, content: 'Q2' },
    ];
    expect(hasCompactableRealMessages(prev, 3)).toBe(true);
  });
});

describe('countCompactableConversationMessages 手动压缩前置计数', () => {
  it('排除压缩卡与 /compact 命令原文', () => {
    const messages = [
      { role: 'user' as const, content: '/compact' },
      { role: 'user' as const, content: '[旧摘要]', meta: { compaction: { level: 'summary' as const, compressedCount: 1, keptCount: 1, at: 1 } } },
      { role: 'user' as const, content: 'Q1' },
      { role: 'assistant' as const, content: 'A1' },
      { role: 'assistant' as const, content: '命令结果', meta: { compactCommand: true } },
    ];
    expect(countCompactableConversationMessages(messages)).toBe(2);
  });

  it('只有命令与压缩卡时计为 0', () => {
    const messages = [
      { role: 'user' as const, content: '/compact soft' },
      { role: 'user' as const, content: '[旧摘要]', meta: { compaction: { level: 'summary' as const, compressedCount: 1, keptCount: 1, at: 1 } } },
    ];
    expect(countCompactableConversationMessages(messages)).toBe(0);
  });
});

describe('hasNoMessagesSinceCompaction 已压缩判定', () => {
  it('压缩卡在首位且长度等于 keptCount+1 时判定已压缩', () => {
    const messages = [
      {
        role: 'user' as const,
        content: '[摘要]',
        meta: { compaction: { level: 'summary' as const, compressedCount: 3, keptCount: 2, at: 1 } },
      },
      { role: 'user' as const, content: '保留问题' },
      { role: 'assistant' as const, content: '保留回答' },
    ];
    expect(hasNoMessagesSinceCompaction(messages)).toBe(true);
  });

  it('压缩卡后追加分隔线与命令结果时仍判定已压缩', () => {
    const messages = [
      {
        role: 'user' as const,
        content: '[摘要]',
        meta: { compaction: { level: 'summary' as const, compressedCount: 3, keptCount: 2, at: 1 } },
      },
      { role: 'user' as const, content: '保留问题' },
      { role: 'assistant' as const, content: '保留回答' },
      {
        role: 'user' as const,
        content: '已压缩 3 条历史消息',
        meta: { compactionDivider: { kind: 'compaction_divider' } },
      },
      { role: 'assistant' as const, content: '已从模型上下文移除 3 条消息', meta: { compactCommand: true } },
    ];
    expect(hasNoMessagesSinceCompaction(messages)).toBe(true);
  });

  it('压缩后有新增消息时不再判定已压缩', () => {
    const messages = [
      {
        role: 'user' as const,
        content: '[摘要]',
        meta: { compaction: { level: 'summary' as const, compressedCount: 3, keptCount: 1, at: 1 } },
      },
      { role: 'assistant' as const, content: '保留回答' },
      { role: 'user' as const, content: '新增问题' },
    ];
    expect(hasNoMessagesSinceCompaction(messages)).toBe(false);
  });

  it('无压缩卡或 keptCount 缺失时返回 false', () => {
    expect(hasNoMessagesSinceCompaction([{ role: 'user' as const, content: 'Q' }])).toBe(false);
    expect(
      hasNoMessagesSinceCompaction([
        {
          role: 'user' as const,
          content: '[摘要]',
          meta: { compaction: { level: 'summary' as const, compressedCount: 1, at: 1 } },
        },
      ]),
    ).toBe(false);
  });
});

describe('resolveCompactionNoOpMessage 手动压缩无操作文案', () => {
  it('区分消息太少、保留窗口、已压缩与摘要失败', () => {
    expect(resolveCompactionNoOpMessage('no-messages')).toContain('消息太少');
    expect(resolveCompactionNoOpMessage('no-compactable-range')).toContain('保留窗口');
    expect(resolveCompactionNoOpMessage('already-compacted')).toContain('已压缩');
    expect(resolveCompactionNoOpMessage('summary-unavailable')).toContain('摘要生成失败');
    expect(resolveCompactionNoOpMessage('method-failed')).toContain('执行失败');
    expect(resolveCompactionNoOpMessage('no-manual-method')).toContain('手动执行');
    expect(resolveCompactionNoOpMessage('method-order-disabled')).toContain('禁用自动压缩');
  });

  it('不再把手动命令的无操作归因为阈值', () => {
    const messages = [
      resolveCompactionNoOpMessage('no-messages'),
      resolveCompactionNoOpMessage('no-compactable-range'),
      resolveCompactionNoOpMessage('already-compacted'),
      resolveCompactionNoOpMessage('summary-unavailable'),
      resolveCompactionNoOpMessage('invalid-range'),
      resolveCompactionNoOpMessage('rewrite-failed'),
      resolveCompactionNoOpMessage('mode-unavailable'),
      resolveCompactionNoOpMessage('no-manual-method'),
      resolveCompactionNoOpMessage('method-failed'),
      resolveCompactionNoOpMessage('compaction-in-progress'),
      resolveCompactionNoOpMessage('running'),
    ];
    for (const message of messages) {
      expect(message).not.toContain('未超过压缩阈值');
    }
  });
});

describe('describeCompactionFallbackReason 摘要回退原因透传', () => {
  it('截断/空/质量拒绝/增量合并/熔断映射为可读标签', () => {
    expect(describeCompactionFallbackReason('历史摘要失败：finishReason: length')).toContain('截断');
    expect(describeCompactionFallbackReason('历史摘要失败：模型未返回正文')).toContain('未返回正文');
    expect(describeCompactionFallbackReason('quality-rejected')).toContain('压缩比不足');
    expect(describeCompactionFallbackReason('merge-failed')).toContain('增量摘要合并失败');
    expect(describeCompactionFallbackReason('summary-circuit-open')).toContain('熔断');
  });

  it('空原因返回空串，超长原始错误截断展示', () => {
    expect(describeCompactionFallbackReason(undefined)).toBe('');
    expect(describeCompactionFallbackReason('   ')).toBe('');
    const long = '上游返回 500：'.repeat(40);
    expect(describeCompactionFallbackReason(long).length).toBeLessThanOrEqual(121);
  });
});
