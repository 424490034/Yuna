/**
 * 上下文构建器单测
 *
 * 锁定派生内核的不变量：纯函数、不改入参、压缩遮蔽、裁剪替换、steer 追加、
 * 工具配对审计、maxMessages 尾部保留。
 */
import {
  BUDGET_TRIM_PLACEHOLDER,
  buildContext,
  buildContextMessages,
} from '../buildContext';
import type { ContextEntry } from '../types';
import { renderBranchSummaryContext } from '../../../session/branchSummaryPromptCore';
import { renderCompactionSummaryContext } from '../compactionSummaryPromptCore';

/** 构造消息条目 */
function messageEntry(
  id: string,
  role: 'user' | 'assistant' | 'tool' | 'system',
  content: string,
): ContextEntry {
  return { id, parentId: null, timestamp: 1, version: 1, kind: 'message', role, content };
}

/** 构造含工具调用的结构化助手正文（结果内联在助手条目内） */
function assistantWithTool(toolUseId: string, result: string): string {
  return JSON.stringify({
    _asyncAssistant: 1,
    v: 1,
    parts: [{ type: 'tool', toolUseId, name: 'read_file', args: {}, result, success: true }],
  });
}

/** 构造仅声明结果侧的工具结果正文（role=tool 条目口径） */
function toolResultBody(toolCallId: string): string {
  return JSON.stringify({ type: 'tool-result', toolCallId, toolName: 'read_file' });
}

describe('buildContext · 空输入与基础投影', () => {
  it('空输入返回空消息数组', () => {
    const result = buildContext([]);
    expect(result.messages).toEqual([]);
    expect(result.stats.messageCount).toBe(0);
    expect(result.brokenToolPairs).toEqual([]);
  });

  it('消息条目按落库顺序投影为 role/content', () => {
    const entries: ContextEntry[] = [
      messageEntry('m1', 'user', '你好'),
      messageEntry('m2', 'assistant', '在的'),
    ];
    const result = buildContext(entries);
    expect(result.messages).toEqual([
      { role: 'user', content: '你好' },
      { role: 'assistant', content: '在的' },
    ]);
    expect(result.appliedEntryIds).toEqual(['m1', 'm2']);
    expect(result.stats.messageCount).toBe(2);
  });

  it('custom_message 条目同样参与投影', () => {
    const entries: ContextEntry[] = [
      {
        id: 'c1',
        parentId: null,
        timestamp: 1,
        version: 1,
        kind: 'custom_message',
        role: 'user',
        content: '自定义消息',
      },
    ];
    expect(buildContext(entries).messages).toEqual([{ role: 'user', content: '自定义消息' }]);
  });

  it('tool 角色条目按正文原样投影', () => {
    const entries: ContextEntry[] = [messageEntry('t1', 'tool', '工具输出')];
    const result = buildContext(entries);
    expect(result.messages).toHaveLength(1);
    expect(result.messages[0].role).toBe('tool');
    expect(JSON.stringify(result.messages[0])).toContain('工具输出');
  });
});

describe('buildContext · 纯函数与不可变性', () => {
  it('同输入两次调用结果深度相等', () => {
    const entries: ContextEntry[] = [
      messageEntry('m1', 'user', '你好'),
      messageEntry('m2', 'assistant', '在的'),
    ];
    expect(buildContext(entries)).toEqual(buildContext(entries));
    expect(buildContextMessages(entries)).toEqual(buildContextMessages(entries));
  });

  it('调用后条目数组内容不变', () => {
    const entries: ContextEntry[] = [
      messageEntry('m1', 'user', '你好'),
      {
        id: 'k1',
        parentId: null,
        timestamp: 2,
        version: 1,
        kind: 'budget_trim',
        targetTokens: 100,
        freedTokens: 50,
        trimmedEntryIds: ['m1'],
      },
    ];
    const before = JSON.stringify(entries);
    buildContext(entries);
    expect(JSON.stringify(entries)).toBe(before);
  });

  it('输出为新数组且不与入参共享引用', () => {
    const entries: ContextEntry[] = [messageEntry('m1', 'user', '你好')];
    const first = buildContext(entries).messages;
    const second = buildContext(entries).messages;
    expect(first).not.toBe(second);
    expect(first[0]).not.toBe(second[0]);
    expect(first).toEqual(second);
  });
});

describe('buildContext · 压缩遮蔽', () => {
  /** 构造「两条消息 + 一条压缩记录」的条目序列 */
  function compactionEntries(): ContextEntry[] {
    return [
      messageEntry('m1', 'user', '被压缩的提问'),
      messageEntry('m2', 'assistant', '被压缩的回答'),
      messageEntry('m3', 'user', '保留的提问'),
      {
        id: 'k1',
        parentId: 'm3',
        timestamp: 3,
        version: 1,
        kind: 'compaction',
        summary: '历史摘要',
        firstKeptEntryId: 'm3',
        tokensBefore: 900,
      },
    ];
  }

  it('firstKeptEntryId 之前的消息不进发送视图', () => {
    const result = buildContext(compactionEntries());
    const texts = result.messages.map((message) => JSON.stringify(message));
    expect(texts.some((text) => text.includes('被压缩的提问'))).toBe(false);
    expect(texts.some((text) => text.includes('被压缩的回答'))).toBe(false);
  });

  it('摘要以 user 消息投影在 firstKeptEntryId 之前', () => {
    const result = buildContext(compactionEntries());
    expect(result.messages[0]).toEqual({ role: 'user', content: renderCompactionSummaryContext('历史摘要') });
    expect(result.messages[1]).toEqual({ role: 'user', content: '保留的提问' });
  });

  it('被遮蔽的条目 id 单独列出且条目仍留在库中', () => {
    const entries = compactionEntries();
    const result = buildContext(entries);
    expect(result.shadowedEntryIds).toEqual(['m1', 'm2']);
    expect(entries).toHaveLength(4);
    expect(result.stats.compactionCount).toBe(1);
  });

  it('锚点失配兜底：保留全部现有消息并置顶摘要卡（不放大丢失）', () => {
    const entries: ContextEntry[] = [
      messageEntry('m1', 'user', '旧消息'),
      messageEntry('m2', 'assistant', '旧回答'),
      {
        id: 'k1',
        parentId: null,
        timestamp: 2,
        version: 1,
        kind: 'compaction',
        summary: '唯一摘要',
        firstKeptEntryId: 'ghost',
        tokensBefore: 100,
      },
    ];
    const result = buildContext(entries);
    // info 失配时摘要卡置顶、已积累消息全保留（压缩失效只损失预算收益，不丢会话上下文）
    expect(result.messages).toEqual([
      { role: 'user', content: renderCompactionSummaryContext('唯一摘要') },
      { role: 'user', content: '旧消息' },
      { role: 'assistant', content: '旧回答' },
    ]);
    expect(result.shadowedEntryIds).toEqual([]);
    expect(result.stats.compactionCount).toBe(1);
  });

  it('锚点失配兜底：二次压缩失配不遮蔽首轮摘要与保留消息', () => {
    const entries: ContextEntry[] = [
      messageEntry('m1', 'user', '旧消息'),
      {
        id: 'k1',
        parentId: null,
        timestamp: 2,
        version: 1,
        kind: 'compaction',
        summary: '首轮摘要',
        firstKeptEntryId: 'm1',
        tokensBefore: 100,
      },
      messageEntry('m2', 'user', '新消息'),
      {
        id: 'k2',
        parentId: null,
        timestamp: 3,
        version: 1,
        kind: 'compaction',
        summary: '失配摘要',
        firstKeptEntryId: 'ghost',
        tokensBefore: 200,
      },
    ];
    const result = buildContext(entries);
    expect(result.messages).toEqual([
      { role: 'user', content: renderCompactionSummaryContext('失配摘要') },
      { role: 'user', content: renderCompactionSummaryContext('首轮摘要') },
      { role: 'user', content: '旧消息' },
      { role: 'user', content: '新消息' },
    ]);
    expect(result.shadowedEntryIds).toEqual([]);
  });
});

describe('buildContext · 分叉投影', () => {
  /** 构造「分叉前消息 + 被弃消息 + 分叉记录 + 新分支消息」的条目序列 */
  function branchEntries(summary: string): ContextEntry[] {
    return [
      messageEntry('m1', 'user', '分叉前的提问'),
      messageEntry('m2', 'assistant', '被弃的回答'),
      messageEntry('m3', 'user', '被弃的追问'),
      {
        id: 'br',
        parentId: 'm1',
        timestamp: 4,
        version: 1,
        kind: 'branch_summary',
        summary,
      },
      messageEntry('m4', 'user', '新分支的提问'),
    ];
  }

  it('分叉点之后的消息被摘要卡替换，新分支消息保留', () => {
    const result = buildContext(branchEntries('分叉摘要'));
    expect(result.messages).toEqual([
      { role: 'user', content: '分叉前的提问' },
      { role: 'user', content: renderBranchSummaryContext('分叉摘要') },
      { role: 'user', content: '新分支的提问' },
    ]);
  });

  it('被弃的非摘要条目进入遮蔽清单且原条目仍在库中', () => {
    const entries = branchEntries('分叉摘要');
    const result = buildContext(entries);
    expect(result.shadowedEntryIds).toEqual(['m2', 'm3']);
    expect(entries).toHaveLength(5);
  });

  it('摘要卡归属分叉条目（appliedEntryIds 含 br 且不含被弃条目）', () => {
    const result = buildContext(branchEntries('分叉摘要'));
    expect(result.appliedEntryIds).toEqual(['m1', 'br', 'm4']);
  });

  it('parentId 为 null 时从根分叉（仅摘要卡与新分支消息）', () => {
    const entries: ContextEntry[] = [
      messageEntry('m1', 'user', '旧提问'),
      { id: 'br', parentId: null, timestamp: 2, version: 1, kind: 'branch_summary', summary: '根分叉摘要' },
      messageEntry('m2', 'user', '新提问'),
    ];
    const result = buildContext(entries);
    expect(result.messages).toEqual([
      { role: 'user', content: renderBranchSummaryContext('根分叉摘要') },
      { role: 'user', content: '新提问' },
    ]);
    expect(result.shadowedEntryIds).toEqual(['m1']);
  });

  it('空摘要分叉不生成卡片（仅截断到分叉点）', () => {
    const result = buildContext(branchEntries('   '));
    expect(result.messages).toEqual([
      { role: 'user', content: '分叉前的提问' },
      { role: 'user', content: '新分支的提问' },
    ]);
    expect(result.shadowedEntryIds).toEqual(['m2', 'm3']);
  });

  it('parentId 未命中时全保留且追加摘要卡（不静默失效）', () => {
    const entries: ContextEntry[] = [
      messageEntry('m1', 'user', '旧提问'),
      { id: 'br', parentId: 'ghost', timestamp: 2, version: 1, kind: 'branch_summary', summary: '幽灵分叉摘要' },
    ];
    const result = buildContext(entries);
    expect(result.messages).toEqual([
      { role: 'user', content: '旧提问' },
      { role: 'user', content: renderBranchSummaryContext('幽灵分叉摘要') },
    ]);
    expect(result.shadowedEntryIds).toEqual([]);
  });

  it('分叉投影与压缩折叠叠加时保持派生纯函数语义', () => {
    const entries: ContextEntry[] = [
      messageEntry('m1', 'user', '旧提问'),
      messageEntry('m2', 'assistant', '旧回答'),
      {
        id: 'k1',
        parentId: 'm2',
        timestamp: 3,
        version: 1,
        kind: 'compaction',
        summary: '历史摘要',
        firstKeptEntryId: 'm2',
        tokensBefore: 900,
      },
      { id: 'br', parentId: 'k1', timestamp: 4, version: 1, kind: 'branch_summary', summary: '分叉摘要' },
      messageEntry('m3', 'user', '新提问'),
    ];
    const first = buildContext(entries);
    const second = buildContext(entries);
    expect(first).toEqual(second);
    expect(first.messages).toEqual([
      { role: 'user', content: renderCompactionSummaryContext('历史摘要') },
      { role: 'user', content: renderBranchSummaryContext('分叉摘要') },
      { role: 'user', content: '新提问' },
    ]);
    expect(first.shadowedEntryIds).toEqual(['m1', 'm2']);
  });
});

describe('buildContext · 裁剪替换', () => {
  /** 构造「一条消息 + 一条裁剪记录」的条目序列 */
  function trimEntries(placeholder?: string): ContextEntry[] {
    return [
      messageEntry('m1', 'user', '原始正文'),
      {
        id: 'k1',
        parentId: 'm1',
        timestamp: 2,
        version: 1,
        kind: 'budget_trim',
        targetTokens: 100,
        freedTokens: 20,
        trimmedEntryIds: ['m1'],
        ...(placeholder ? { placeholder } : {}),
      },
    ];
  }

  it('被裁剪条目仍在输出中但正文变为缺省占位串', () => {
    const result = buildContext(trimEntries());
    expect(result.messages).toHaveLength(1);
    expect(result.messages[0]).toEqual({ role: 'user', content: BUDGET_TRIM_PLACEHOLDER });
    expect(result.trimmedEntryIds).toEqual(['m1']);
    expect(result.stats.trimCount).toBe(1);
  });

  it('裁剪记录自带占位串时以其为准', () => {
    const result = buildContext(trimEntries('（已按预算裁剪）'));
    expect(result.messages[0]).toEqual({ role: 'user', content: '（已按预算裁剪）' });
  });

  it('缺省占位串为固定字面量（折叠文本不随原正文长度滚动）', () => {
    expect(BUDGET_TRIM_PLACEHOLDER).toBe('[工具结果已裁剪]');
  });
});

describe('buildContext · steer 追加', () => {
  /** 构造「一条消息 + 两条 steer」的条目序列 */
  function steerEntries(): ContextEntry[] {
    return [
      messageEntry('m1', 'user', '原始提问'),
      {
        id: 's1',
        parentId: 'm1',
        timestamp: 2,
        version: 1,
        kind: 'steer',
        content: '先看测试',
      },
      {
        id: 's2',
        parentId: 'm1',
        timestamp: 3,
        version: 1,
        kind: 'steer',
        content: '再看实现',
      },
    ];
  }

  it('未消费的 steer 以 user 消息追加在序列末尾', () => {
    const result = buildContext(steerEntries());
    expect(result.messages).toEqual([
      { role: 'user', content: '原始提问' },
      { role: 'user', content: '先看测试' },
      { role: 'user', content: '再看实现' },
    ]);
    expect(result.stats.steerCount).toBe(2);
  });

  it('已消费的 steer 不进发送视图', () => {
    const entries = steerEntries();
    const second = entries[2];
    if (second.kind === 'steer') {
      second.consumed = true;
    }
    const result = buildContext(entries);
    expect(result.messages).toHaveLength(2);
    expect(result.stats.steerCount).toBe(1);
  });

  it('steer 追加顺序稳定（两次调用结果一致）', () => {
    const entries = steerEntries();
    expect(buildContext(entries).messages).toEqual(buildContext(entries).messages);
  });
});

describe('buildContext · 工具配对审计', () => {
  /** 构造「助手发起调用 + 独立工具结果」的条目序列 */
  function toolPairEntries(): ContextEntry[] {
    return [
      messageEntry('m1', 'assistant', assistantWithTool('call-1', '')),
      messageEntry('m2', 'tool', toolResultBody('call-1')),
    ];
  }

  it('调用与结果同时在场时不算断裂', () => {
    const result = buildContext(toolPairEntries());
    expect(result.brokenToolPairs).toEqual([]);
  });

  it('工具结果被裁剪而调用未被裁剪时报告配对断裂', () => {
    const entries = toolPairEntries();
    entries.push({
      id: 'k1',
      parentId: 'm2',
      timestamp: 3,
      version: 1,
      kind: 'budget_trim',
      targetTokens: 10,
      freedTokens: 5,
      trimmedEntryIds: ['m2'],
    });
    const result = buildContext(entries);
    expect(result.brokenToolPairs).toEqual(['call-1']);
  });

  it('调用与结果同时被裁剪时不报告断裂', () => {
    const entries = toolPairEntries();
    entries.push({
      id: 'k1',
      parentId: 'm2',
      timestamp: 3,
      version: 1,
      kind: 'budget_trim',
      targetTokens: 10,
      freedTokens: 5,
      trimmedEntryIds: ['m1', 'm2'],
    });
    const result = buildContext(entries);
    expect(result.brokenToolPairs).toEqual([]);
  });

  it('工具结果条目被裁剪后仍是占位正文（不丢消息、保留配对 id）', () => {
    const entries = toolPairEntries();
    entries.push({
      id: 'k1',
      parentId: 'm2',
      timestamp: 3,
      version: 1,
      kind: 'budget_trim',
      targetTokens: 10,
      freedTokens: 5,
      trimmedEntryIds: ['m2'],
    });
    const result = buildContext(entries);
    expect(result.messages).toHaveLength(2);
    // info 裁剪后必须仍是 tool-result 数组（字符串 content 会打崩 provider 组装）
    expect(result.messages[1]).toEqual({
      role: 'tool',
      content: [
        {
          type: 'tool-result',
          toolCallId: 'call-1',
          toolName: 'read_file',
          output: { type: 'text', value: BUDGET_TRIM_PLACEHOLDER },
        },
      ],
    });
  });

  it('调用被裁剪而结果仍在时报告配对断裂（工具结果成孤儿）', () => {
    const entries = toolPairEntries();
    entries.push({
      id: 'k1',
      parentId: 'm2',
      timestamp: 3,
      version: 1,
      kind: 'budget_trim',
      targetTokens: 10,
      freedTokens: 5,
      trimmedEntryIds: ['m1'],
    });
    const result = buildContext(entries);
    expect(result.brokenToolPairs).toEqual(['call-1']);
    expect(result.messages).toHaveLength(2);
  });

  it('精确替换仅改写命中 toolCallId 的结果块，同消息其他结果与裁剪头尾保留', () => {
    const entries: ContextEntry[] = [
      messageEntry('m1', 'assistant', assistantWithTool('call-1', '')),
      {
        id: 'm2',
        parentId: 'm1',
        timestamp: 2,
        version: 1,
        kind: 'message',
        role: 'tool',
        content: 'tool',
        blocks: [
          {
            type: 'tool-result',
            toolCallId: 'call-1',
            toolName: 'bash',
            output: { type: 'text', value: '旧结果一' },
          },
          {
            type: 'tool-result',
            toolCallId: 'call-2',
            toolName: 'read',
            output: { type: 'text', value: '旧结果二' },
          },
        ],
      },
      {
        id: 'k1',
        parentId: 'm2',
        timestamp: 3,
        version: 1,
        kind: 'budget_trim',
        targetTokens: 10,
        freedTokens: 5,
        trimmedEntryIds: ['m2'],
        placeholder: BUDGET_TRIM_PLACEHOLDER,
        replacements: [
          { toolCallId: 'call-1', output: { type: 'text', value: '头部\n\n[... tool result middle pruned ...]\n\n尾部' } },
        ],
      },
    ];
    const result = buildContext(entries);
    const toolMessage = result.messages[1];
    expect(toolMessage.role).toBe('tool');
    if (toolMessage.role !== 'tool' || typeof toolMessage.content === 'string') {
      throw new Error('工具消息应为结构化 tool-result 数组');
    }
    const [first, second] = toolMessage.content;
    expect(first).toEqual({
      type: 'tool-result',
      toolCallId: 'call-1',
      toolName: 'bash',
      output: { type: 'text', value: '头部\n\n[... tool result middle pruned ...]\n\n尾部' },
    });
    expect(second).toEqual({
      type: 'tool-result',
      toolCallId: 'call-2',
      toolName: 'read',
      output: { type: 'text', value: '旧结果二' },
    });
  });

  it('工具结果 content 多模态输出经条目投影保持 content 形态', () => {
    const entries: ContextEntry[] = [
      messageEntry('m1', 'assistant', assistantWithTool('call-1', '')),
      {
        id: 'm2',
        parentId: 'm1',
        timestamp: 2,
        version: 1,
        kind: 'message',
        role: 'tool',
        content: 'tool',
        blocks: [
          {
            type: 'tool-result',
            toolCallId: 'call-1',
            toolName: 'view_image',
            output: {
              type: 'content',
              value: [
                { type: 'text', text: '截图结果' },
                { type: 'media', data: 'AAAA', mediaType: 'image/png' },
              ],
            },
          },
        ],
      },
    ];
    const result = buildContext(entries);
    const toolMessage = result.messages[1];
    expect(toolMessage.role).toBe('tool');
    if (toolMessage.role !== 'tool' || typeof toolMessage.content === 'string') {
      throw new Error('工具消息应为结构化 tool-result 数组');
    }
    const part = toolMessage.content[0];
    expect(part.type).toBe('tool-result');
    if (part.type !== 'tool-result') {
      throw new Error('应为 tool-result 分片');
    }
    expect(part.output).toEqual({
      type: 'content',
      value: [
        { type: 'text', text: '截图结果' },
        { type: 'media', data: 'AAAA', mediaType: 'image/png' },
      ],
    });
  });
});

describe('buildContext · 混合序列稳定性', () => {
  it('压缩 + 裁剪 + steer 混合序列的派生结果逐次一致', () => {
    const entries: ContextEntry[] = [
      messageEntry('m1', 'user', '被压缩的提问'),
      messageEntry('m2', 'assistant', '被压缩的回答'),
      messageEntry('m3', 'user', '保留的提问'),
      {
        id: 'k1',
        parentId: 'm3',
        timestamp: 3,
        version: 1,
        kind: 'compaction',
        summary: '历史摘要',
        firstKeptEntryId: 'm3',
        tokensBefore: 900,
      },
      {
        id: 'k2',
        parentId: 'm3',
        timestamp: 4,
        version: 1,
        kind: 'budget_trim',
        targetTokens: 100,
        freedTokens: 20,
        trimmedEntryIds: ['m3'],
      },
      {
        id: 's1',
        parentId: 'm3',
        timestamp: 5,
        version: 1,
        kind: 'steer',
        content: '补充要求',
      },
    ];
    const first = buildContext(entries);
    const second = buildContext(entries);
    expect(first).toEqual(second);
    expect(first.messages).toEqual([
      { role: 'user', content: renderCompactionSummaryContext('历史摘要') },
      { role: 'user', content: BUDGET_TRIM_PLACEHOLDER },
      { role: 'user', content: '补充要求' },
    ]);
    expect(first.shadowedEntryIds).toEqual(['m1', 'm2']);
    expect(first.trimmedEntryIds).toEqual(['m3']);
    expect(first.stats).toEqual({
      messageCount: 3,
      compactionCount: 1,
      trimCount: 1,
      steerCount: 1,
    });
  });
});

describe('buildContext · maxMessages 截断', () => {
  it('超出上限时从尾部保留最新消息', () => {
    const entries: ContextEntry[] = [
      messageEntry('m1', 'user', '一'),
      messageEntry('m2', 'assistant', '二'),
      messageEntry('m3', 'user', '三'),
    ];
    const result = buildContext(entries, { maxMessages: 2 });
    expect(result.messages).toEqual([
      { role: 'assistant', content: '二' },
      { role: 'user', content: '三' },
    ]);
  });

  it('未超限时不受影响', () => {
    const entries: ContextEntry[] = [messageEntry('m1', 'user', '一')];
    expect(buildContext(entries, { maxMessages: 10 }).messages).toHaveLength(1);
  });
});

describe('buildContext · 构建选项', () => {
  it('system 以系统消息前置到发送视图', () => {
    const entries: ContextEntry[] = [messageEntry('m1', 'user', '你好')];
    const result = buildContext(entries, { system: '你是助手' });
    expect(result.messages[0]).toEqual({ role: 'system', content: '你是助手' });
    expect(result.messages[1]).toEqual({ role: 'user', content: '你好' });
  });

  it('maxMessages 只约束对话消息（系统提示始终保留）', () => {
    const entries: ContextEntry[] = [
      messageEntry('m1', 'user', '一'),
      messageEntry('m2', 'assistant', '二'),
      messageEntry('m3', 'user', '三'),
    ];
    const result = buildContext(entries, { system: '你是助手', maxMessages: 1 });
    expect(result.messages).toEqual([
      { role: 'system', content: '你是助手' },
      { role: 'user', content: '三' },
    ]);
  });

  it('includeToolResults 置 false 时工具结果消息不进发送视图', () => {
    const entries: ContextEntry[] = [
      messageEntry('m1', 'assistant', assistantWithTool('call-1', '')),
      messageEntry('m2', 'tool', assistantWithTool('call-1', '文件内容')),
    ];
    const result = buildContext(entries, { includeToolResults: false });
    expect(result.messages).toHaveLength(1);
    expect(result.messages[0].role).toBe('assistant');
  });
});
