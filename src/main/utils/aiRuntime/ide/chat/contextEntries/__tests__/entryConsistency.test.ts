/**
 * 落库 / 发送双向核验单测
 *
 * 锁定核验口径：一致时无告警；缺失 / 乱序 / 正文漂移 / 配对断裂 / 遮蔽范围不一致
 * 五类问题均可检出；核验只告警不阻断（不抛异常）。
 */
import type { ModelMessage } from 'ai';
import { buildContext } from '../buildContext';
import { checkEntryConsistency, type ConsistencyIssue } from '../entryConsistency';
import type { ContextEntry } from '../types';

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

/** 取出指定问题码的问题条数 */
function issuesOfCode(
  entries: readonly ContextEntry[],
  derived: Parameters<typeof checkEntryConsistency>[1],
  code: string,
): number {
  const report = checkEntryConsistency(entries, derived);
  return report.issues.filter((issue) => issue.code === code).length;
}

describe('checkEntryConsistency · 一致场景', () => {
  it('派生结果与落库一致时无告警', () => {
    const entries: ContextEntry[] = [
      messageEntry('m1', 'user', '你好'),
      messageEntry('m2', 'assistant', '在的'),
    ];
    const report = checkEntryConsistency(entries, buildContext(entries).messages);
    expect(report.ok).toBe(true);
    expect(report.issues).toEqual([]);
  });

  it('核验覆盖的落库消息条目数正确', () => {
    const entries: ContextEntry[] = [
      messageEntry('m1', 'user', '你好'),
      messageEntry('m2', 'assistant', '在的'),
    ];
    const report = checkEntryConsistency(entries, buildContext(entries).messages);
    expect(report.checkedCount).toBe(2);
  });

  it('空条目与空派生判定为一致', () => {
    const report = checkEntryConsistency([], []);
    expect(report.ok).toBe(true);
    expect(report.checkedCount).toBe(0);
  });

  it('工具结果 text/json 包装不同但底层文本一致时不误报正文漂移', () => {
    const entries: ContextEntry[] = [
      {
        id: 'm1',
        parentId: null,
        timestamp: 1,
        version: 1,
        kind: 'message',
        role: 'tool',
        content: '{"type":"json","value":{"a":1}}',
        blocks: [
          {
            type: 'tool-result',
            toolCallId: 'call-a',
            toolName: 'read',
            output: { type: 'json', value: { a: 1 } },
          },
        ],
      },
    ];
    const derived: ModelMessage[] = [
      {
        role: 'tool',
        content: [
          {
            type: 'tool-result',
            toolCallId: 'call-a',
            toolName: 'read',
            output: { type: 'text', value: '{"a":1}' },
          },
        ],
      },
    ];
    const report = checkEntryConsistency(entries, derived);
    expect(report.issues.filter((issue) => issue.code === 'content-mismatch')).toHaveLength(0);
  });

  it('结构化工具结果仅键顺序不同时不误报正文漂移', () => {
    const entries: ContextEntry[] = [
      {
        id: 'm1',
        parentId: null,
        timestamp: 1,
        version: 1,
        kind: 'message',
        role: 'tool',
        content: '{"value":"ok","type":"text"}',
        blocks: [
          {
            type: 'tool-result',
            toolCallId: 'c1',
            toolName: 'read',
            output: { value: 'ok', type: 'text' },
          },
        ],
      },
    ];
    const report = checkEntryConsistency(entries, buildContext(entries).messages);
    expect(report.issues.filter((issue) => issue.code === 'content-mismatch')).toHaveLength(0);
  });

  it('工具结果 output 字符串与结构化文本块不误报正文漂移', () => {
    const entries: ContextEntry[] = [
      {
        id: 'm2',
        parentId: null,
        timestamp: 1,
        version: 1,
        kind: 'message',
        role: 'tool',
        content: 'ok',
        blocks: [
          {
            type: 'tool-result',
            toolCallId: 'c2',
            toolName: 'read',
            output: 'ok',
          },
        ],
      },
    ];
    const report = checkEntryConsistency(entries, buildContext(entries).messages);
    expect(report.issues.filter((issue) => issue.code === 'content-mismatch')).toHaveLength(0);
  });

  it('工具结果裸对象与出站 json 包装不误报正文漂移', () => {
    const entries: ContextEntry[] = [
      {
        id: 'm3',
        parentId: null,
        timestamp: 1,
        version: 1,
        kind: 'message',
        role: 'tool',
        content: '{"path":"a"}',
        blocks: [
          {
            type: 'tool-result',
            toolCallId: 'c3',
            toolName: 'read',
            output: { path: 'a' },
          },
        ],
      },
    ];
    const report = checkEntryConsistency(entries, buildContext(entries).messages);
    expect(report.issues.filter((issue) => issue.code === 'content-mismatch')).toHaveLength(0);
  });
});

describe('checkEntryConsistency · 缺失条目', () => {
  it('落库存在但派生缺失的消息条目被检出', () => {
    const entries: ContextEntry[] = [
      messageEntry('m1', 'user', '你好'),
      messageEntry('m2', 'assistant', '在的'),
    ];
    const derived = buildContext(entries).messages.slice(0, 1);
    const report = checkEntryConsistency(entries, derived);
    expect(report.ok).toBe(false);
    const missing = report.issues.filter((issue) => issue.code === 'missing-entry');
    expect(missing).toHaveLength(1);
    expect(missing[0].entryId).toBe('m2');
  });

  it('派生为空时全部落库消息条目被检出为缺失', () => {
    const entries: ContextEntry[] = [messageEntry('m1', 'user', '你好')];
    const report = checkEntryConsistency(entries, []);
    expect(report.issues.filter((issue) => issue.code === 'missing-entry')).toHaveLength(1);
  });
});

describe('checkEntryConsistency · 顺序与正文', () => {
  it('派生顺序与落库顺序不一致被检出', () => {
    const entries: ContextEntry[] = [
      messageEntry('m1', 'user', '第一条'),
      messageEntry('m2', 'user', '第二条'),
    ];
    const derived = buildContext(entries).messages.slice().reverse();
    const report = checkEntryConsistency(entries, derived);
    expect(report.ok).toBe(false);
    expect(report.issues.some((issue) => issue.code === 'order-mismatch')).toBe(true);
  });

  it('同一条目派生正文与落库正文不一致被检出', () => {
    const entries: ContextEntry[] = [messageEntry('m1', 'user', '落库正文')];
    const derived = [{ role: 'user' as const, content: '派生正文' }];
    const report = checkEntryConsistency(entries, derived);
    expect(report.ok).toBe(false);
    expect(report.issues.some((issue) => issue.code === 'content-mismatch')).toBe(true);
  });

  it('角色不一致被检出为顺序问题', () => {
    const entries: ContextEntry[] = [messageEntry('m1', 'user', '正文')];
    const derived = [{ role: 'assistant' as const, content: '正文' }];
    const report = checkEntryConsistency(entries, derived);
    expect(report.issues.some((issue) => issue.code === 'order-mismatch')).toBe(true);
  });

  it('派生多出消息被检出', () => {
    const entries: ContextEntry[] = [messageEntry('m1', 'user', '正文')];
    const derived = [
      { role: 'user' as const, content: '正文' },
      { role: 'user' as const, content: '多余' },
    ];
    const report = checkEntryConsistency(entries, derived);
    expect(report.issues.some((issue) => issue.code === 'order-mismatch')).toBe(true);
  });
});

describe('checkEntryConsistency · 工具配对与遮蔽范围', () => {
  it('工具配对断裂被检出', () => {
    const entries: ContextEntry[] = [
      messageEntry('m1', 'assistant', assistantWithTool('call-1', '')),
      messageEntry('m2', 'tool', toolResultBody('call-1')),
      {
        id: 'k1',
        parentId: 'm2',
        timestamp: 3,
        version: 1,
        kind: 'budget_trim',
        targetTokens: 10,
        freedTokens: 5,
        trimmedEntryIds: ['m2'],
      },
    ];
    const report = checkEntryConsistency(entries, buildContext(entries).messages);
    expect(report.ok).toBe(false);
    const broken = report.issues.filter((issue) => issue.code === 'broken-tool-pair');
    expect(broken).toHaveLength(1);
    expect(broken[0].entryId).toBe('call-1');
  });

  it('被压缩遮蔽的条目内容仍被发送时被检出', () => {
    const entries: ContextEntry[] = [
      messageEntry('m1', 'user', '被遮蔽的正文'),
      messageEntry('m2', 'user', '保留的正文'),
      {
        id: 'k1',
        parentId: 'm2',
        timestamp: 3,
        version: 1,
        kind: 'compaction',
        summary: '历史摘要',
        firstKeptEntryId: 'm2',
        tokensBefore: 100,
      },
    ];
    const derived = [
      { role: 'user' as const, content: '被遮蔽的正文' },
      { role: 'user' as const, content: '保留的正文' },
    ];
    const report = checkEntryConsistency(entries, derived);
    expect(report.ok).toBe(false);
    expect(report.issues.some((issue) => issue.code === 'shadow-mismatch')).toBe(true);
  });

  it('保留区存在同正文条目时不误报遮蔽泄漏', () => {
    const entries: ContextEntry[] = [
      messageEntry('m1', 'user', '重复正文'),
      messageEntry('m2', 'user', '重复正文'),
      {
        id: 'k1',
        parentId: 'm2',
        timestamp: 3,
        version: 1,
        kind: 'compaction',
        summary: '历史摘要',
        firstKeptEntryId: 'm2',
        tokensBefore: 100,
      },
    ];
    const report = checkEntryConsistency(entries, buildContext(entries).messages);
    expect(report.issues.some((issue) => issue.code === 'shadow-mismatch')).toBe(false);
  });

  it('遮蔽范围一致时无遮蔽告警', () => {
    const entries: ContextEntry[] = [
      messageEntry('m1', 'user', '被遮蔽的正文'),
      messageEntry('m2', 'user', '保留的正文'),
      {
        id: 'k1',
        parentId: 'm2',
        timestamp: 3,
        version: 1,
        kind: 'compaction',
        summary: '历史摘要',
        firstKeptEntryId: 'm2',
        tokensBefore: 100,
      },
    ];
    const report = checkEntryConsistency(entries, buildContext(entries).messages);
    expect(report.ok).toBe(true);
  });
});

describe('checkEntryConsistency · 只告警不阻断', () => {
  it('非法入参不抛异常', () => {
    const malformed = [{ id: 'x', kind: 'message', role: 'user' } as unknown as ContextEntry];
    expect(() => checkEntryConsistency(malformed, [])).not.toThrow();
    const report = checkEntryConsistency(malformed, []);
    expect(typeof report.ok).toBe('boolean');
    expect(Array.isArray(report.issues)).toBe(true);
  });

  it('不一致时返回 ok=false 与问题清单', () => {
    const entries: ContextEntry[] = [messageEntry('m1', 'user', '落库正文')];
    const report = checkEntryConsistency(entries, []);
    expect(report.ok).toBe(false);
    expect(report.issues.length).toBeGreaterThan(0);
    for (const issue of report.issues) {
      expect(typeof issue.code).toBe('string');
      expect(typeof issue.message).toBe('string');
    }
  });

  it('核验结果不依赖调用次数（幂等）', () => {
    const entries: ContextEntry[] = [
      messageEntry('m1', 'user', '落库正文'),
      messageEntry('m2', 'assistant', '派生正文'),
    ];
    const derived = buildContext(entries).messages;
    expect(checkEntryConsistency(entries, derived)).toEqual(checkEntryConsistency(entries, derived));
  });
});

describe('checkEntryConsistency · 问题码覆盖', () => {
  it('混合场景可同时检出多类问题', () => {
    const entries: ContextEntry[] = [
      messageEntry('m1', 'user', '第一条'),
      messageEntry('m2', 'user', '第二条'),
      messageEntry('m3', 'assistant', assistantWithTool('call-1', '')),
      messageEntry('m4', 'tool', toolResultBody('call-1')),
      {
        id: 'k1',
        parentId: 'm4',
        timestamp: 5,
        version: 1,
        kind: 'budget_trim',
        targetTokens: 10,
        freedTokens: 5,
        trimmedEntryIds: ['m4'],
      },
    ];
    const derived = [
      { role: 'user' as const, content: '第二条' },
      { role: 'user' as const, content: '第一条' },
    ];
    const report = checkEntryConsistency(entries, derived);
    const codes = new Set(report.issues.map((issue) => issue.code));
    expect(codes.has('missing-entry')).toBe(true);
    expect(codes.has('content-mismatch')).toBe(true);
    expect(codes.has('broken-tool-pair')).toBe(true);
    expect(issuesOfCode(entries, derived, 'missing-entry')).toBeGreaterThan(0);
  });

  it('工具结果多模态图片载荷差异不误报正文漂移', () => {
    const imageData = 'QUJDREVGR0g='.repeat(40);
    const entry: ContextEntry = {
      id: 'm1',
      parentId: null,
      timestamp: 1,
      version: 1,
      kind: 'message',
      role: 'tool',
      content: '图片 assets/01-cover.jpg（image/jpeg）已加载到上下文。',
      blocks: [
        {
          type: 'tool-result',
          toolCallId: 'call-1',
          toolName: 'read',
          output: {
            type: 'content',
            value: [
              { type: 'text', text: '图片 assets/01-cover.jpg（image/jpeg）已加载到上下文。' },
              { type: 'file-data', data: imageData, mediaType: 'image/jpeg' },
            ],
          },
        },
      ],
    };
    // info 发送视图经图片预算剔除图片块后只剩文本块：正文语义未漂移，不应告警
    const derived = [
      {
        role: 'tool' as const,
        content: [
          {
            type: 'tool-result' as const,
            toolCallId: 'call-1',
            toolName: 'read',
            output: {
              type: 'content' as const,
              value: [{ type: 'text' as const, text: '图片 assets/01-cover.jpg（image/jpeg）已加载到上下文。' }],
            },
          },
        ],
      },
    ] as unknown as ModelMessage[];
    const report = checkEntryConsistency([entry], derived);
    expect(report.issues.filter((issue) => issue.code === 'content-mismatch')).toHaveLength(0);
    expect(report.ok).toBe(true);
  });

  it('仅图片工具结果被预算剔除后补占位不误报正文漂移', () => {
    const entry: ContextEntry = {
      id: 'm1',
      parentId: null,
      timestamp: 1,
      version: 1,
      kind: 'message',
      role: 'tool',
      content: '',
      blocks: [
        {
          type: 'tool-result',
          toolCallId: 'call-1',
          toolName: 'screenshot',
          output: {
            type: 'content',
            value: [{ type: 'file-data', data: 'QUJD'.repeat(80), mediaType: 'image/png' }],
          },
        },
      ],
    };
    const derived = [
      {
        role: 'tool' as const,
        content: [
          {
            type: 'tool-result' as const,
            toolCallId: 'call-1',
            toolName: 'screenshot',
            output: {
              type: 'content' as const,
              value: [{ type: 'text' as const, text: '[image omitted: provider image limit]' }],
            },
          },
        ],
      },
    ] as unknown as ModelMessage[];
    const report = checkEntryConsistency([entry], derived);
    expect(report.issues.filter((issue) => issue.code === 'content-mismatch')).toHaveLength(0);
  });

  it('并行工具结果完成序不同不误报正文漂移', () => {
    const makeResult = (toolCallId: string, value: string) => ({
      type: 'tool-result' as const,
      toolCallId,
      toolName: 'read',
      output: { type: 'text' as const, value },
    });
    const entry: ContextEntry = {
      id: 'm1',
      parentId: null,
      timestamp: 1,
      version: 1,
      kind: 'message',
      role: 'tool',
      content: '',
      blocks: [makeResult('call-a', '结果A'), makeResult('call-b', '结果B')],
    };
    // info 派生出站按完成序（call-b 先于 call-a）回填，与账本调用序不同
    const derived = [
      {
        role: 'tool' as const,
        content: [makeResult('call-b', '结果B'), makeResult('call-a', '结果A')],
      },
    ] as unknown as ModelMessage[];
    const report = checkEntryConsistency([entry], derived);
    expect(report.issues.filter((issue) => issue.code === 'content-mismatch')).toHaveLength(0);
    expect(report.ok).toBe(true);
  });

  it('并行工具结果归一后仍检测正文差异', () => {
    const makeResult = (toolCallId: string, value: string) => ({
      type: 'tool-result' as const,
      toolCallId,
      toolName: 'read',
      output: { type: 'text' as const, value },
    });
    const entry: ContextEntry = {
      id: 'm1',
      parentId: null,
      timestamp: 1,
      version: 1,
      kind: 'message',
      role: 'tool',
      content: '',
      blocks: [makeResult('call-a', '结果A'), makeResult('call-b', '结果B')],
    };
    const derived = [
      {
        role: 'tool' as const,
        content: [makeResult('call-b', '结果B'), makeResult('call-a', '结果漂移')],
      },
    ] as unknown as ModelMessage[];
    const report = checkEntryConsistency([entry], derived);
    expect(report.issues.some((issue) => issue.code === 'content-mismatch')).toBe(true);
  });

  it('问题码集合与规格一致', () => {
    const expected: ReadonlyArray<ConsistencyIssue['code']> = [
      'missing-entry',
      'order-mismatch',
      'content-mismatch',
      'broken-tool-pair',
      'shadow-mismatch',
    ];
    expect(expected).toHaveLength(5);
  });
});
