import {
  buildCompactionSummaryMessage,
  collectCompactedTaskCallIds,
  isCompactCommandText,
  isRetainedFromValid,
  rewriteCompactedHistory,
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
