// src/main/utils/aiRuntime/ide/__tests__/chatContextCore.test.ts
import {
  applyTurnToolResultBudget,
  deferredMcpTools,
  estimateHistoryTokens,
  compactHistoryForSend,
  shouldRegenerateSummary,
  type CompactHistoryItem,
  type SummaryCache,
} from '../chat/chatContextCore';
import {
  parseAgentAssistantPayload,
  stringifyAgentAssistantPayload,
  type AgentAssistantPayload,
} from '../chat/structuredAssistantCore';

/** 构建带超长工具结果的结构化助手消息字符串 */
function structuredContent(resultLen: number, text = '轮1'): string {
  const payload: AgentAssistantPayload = {
    _asyncAssistant: 1,
    v: 1,
    parts: [
      { type: 'text', text },
      { type: 'tool', toolUseId: 'c1', name: 'read_file', args: {}, result: 'x'.repeat(resultLen), success: true },
    ],
  };
  return stringifyAgentAssistantPayload(payload);
}

/** 构建带两个工具结果（旧超长 + 新保留）的结构化助手消息字符串（总和口径测试用） */
function dualToolContent(oldLen: number, newLen: number, text = '轮1'): string {
  const payload: AgentAssistantPayload = {
    _asyncAssistant: 1,
    v: 1,
    parts: [
      { type: 'text', text },
      { type: 'tool', toolUseId: 'c1', name: 'read_file', args: {}, result: 'x'.repeat(oldLen), success: true },
      { type: 'tool', toolUseId: 'c2', name: 'grep', args: {}, result: 'y'.repeat(newLen), success: true },
    ],
  };
  return stringifyAgentAssistantPayload(payload);
}

/** chatContextCore 双格式工具结果预算 */
describe('chatContextCore applyTurnToolResultBudget', () => {
  it('结构化消息：超预算从旧到新整条替换，最新结果保留（总和口径对齐 XML 路径）', () => {
    const raw = dualToolContent(600, 4);
    const out = applyTurnToolResultBudget(raw, 100);
    const p = parseAgentAssistantPayload(out)!;
    // info 旧结果整条替换为占位摘要（含原长度），最新结果恒保留
    expect(p.parts[1]).toMatchObject({
      type: 'tool',
      result: expect.stringContaining('truncated for context budget'),
    });
    expect((p.parts[1] as { result: string }).result).toContain('original 600 chars');
    expect(p.parts[2]).toMatchObject({ type: 'tool', result: 'yyyy' });
    // info 文本块保持不变
    expect(p.parts[0]).toMatchObject({ type: 'text', text: '轮1' });
  });

  it('结构化消息：预算内原样返回', () => {
    const raw = structuredContent(10);
    expect(applyTurnToolResultBudget(raw, 40000)).toBe(raw);
  });

  it('结构化消息：预算为 0 不限制直接返回', () => {
    const raw = structuredContent(600);
    expect(applyTurnToolResultBudget(raw, 0)).toBe(raw);
  });

  it('旧 XML 消息：超预算走 XML 正则区间替换为占位摘要', () => {
    const old = 'x'.repeat(600);
    const content =
      `<tool_result tool="old" success="true">${old}</tool_result>\n` +
      `<tool_result tool="new" success="true">keep</tool_result>\n`;
    const out = applyTurnToolResultBudget(content, 100);
    // info XML 回退路径：早期结果替换为占位摘要，最新结果保留
    expect(out).toContain('budget-trimmed');
    expect(out).toContain('>keep<');
  });

  it('畸形 JSON 结构化判定失败时回退 XML 路径且不误伤', () => {
    const raw = '不是 JSON 也不是 XML';
    expect(applyTurnToolResultBudget(raw, 10)).toBe(raw);
  });
});

/** 构建普通历史条目 */
function hist(role: 'user' | 'assistant', content: string): CompactHistoryItem {
  return { role, content };
}

/** 三级上下文压缩（estimateHistoryTokens + compactHistoryForSend） */
describe('chatContextCore 三级压缩', () => {
  it('用例1：未超限返回 level none 且原样', () => {
    const history = [hist('user', 'a'.repeat(100)), hist('assistant', 'b'.repeat(100))];
    const result = compactHistoryForSend(history, { tokenLimit: 1000, recentKeep: 4 });
    expect(result.level).toBe('none');
    expect(result.items).toHaveLength(2);
    // info 原样返回（同引用，未重建数组）
    expect(result.items).toBe(history);
    expect(result.summarizedUpTo).toBeUndefined();
  });

  it('用例2：超限但预算裁剪工具结果后达标返回 budget（结构化消息）', () => {
    // info 结构化 assistant：旧轮 tool result 6000 字符（可牺牲）+ 最新结果 100 字符（恒保留）
    const big = dualToolContent(6000, 100, '早期轮次');
    const history: CompactHistoryItem[] = [
      { role: 'assistant', content: big },
      hist('user', 'u2'),
      hist('assistant', 'a2'),
      hist('user', 'u3'),
      hist('assistant', 'a3'),
      hist('user', 'u4'),
    ];
    // info tokenLimit=300：原始约 1530 token 超限；L1 收紧预算后旧结果整条替换为占位达标
    const result = compactHistoryForSend(history, { tokenLimit: 300, recentKeep: 4 });
    expect(result.level).toBe('budget');
    expect(result.summarizedUpTo).toBeUndefined();
    const p = parseAgentAssistantPayload(result.items[0].content)!;
    // info 旧结果整条替换为占位（总和口径最后一条恒保留）
    expect((p.parts[1] as { result: string }).result).toContain('truncated');
    expect((p.parts[2] as { result: string }).result).toBe('y'.repeat(100));
    // info 最近 4 条保持原文
    expect(result.items[1].content).toBe('u2');
    expect(result.items[5].content).toBe('u4');
  });

  it('用例3：summaryText 提供且裁剪不够返回 summary，前段替换为摘要消息', () => {
    const history: CompactHistoryItem[] = [
      hist('user', '旧1'),
      hist('assistant', '旧2'),
      hist('user', '旧3'),
      hist('assistant', '旧4'),
      hist('user', '近5'),
      hist('assistant', '近6'),
    ];
    // info 每条 3 字符 ≈ 1 token；tokenLimit=2：预算裁剪无工具结果可裁，
    // info 设计优先级：summaryText 非空即走 L2 摘要替换（压缩区间 0..3 换为摘要消息），不再降级丢最旧
    const result = compactHistoryForSend(history, {
      tokenLimit: 2,
      recentKeep: 2,
      summaryText: '这是历史摘要',
    });
    expect(result.level).toBe('summary');
    // info 前段（索引 0..3）替换为单条 user 摘要消息
    expect(result.items).toHaveLength(3);
    expect(result.items[0].role).toBe('user');
    expect(result.items[0].content).toBe('[历史摘要]\n这是历史摘要');
    // info 最近 recentKeep 条保留原文
    expect(result.items[1].content).toBe('近5');
    expect(result.items[2].content).toBe('近6');
    // info summarizedUpTo 为摘要覆盖条数（新语义，对齐 SummaryCache 基线）：压缩区间 0..keepStart 共 4 条
    expect(result.summarizedUpTo).toBe(4);
    // info 输入数组未被修改（落库原文不变硬性验收）
    expect(history).toHaveLength(6);
    expect(history[0].content).toBe('旧1');
    expect(history[3].content).toBe('旧4');
  });

  it('用例4：summaryText 为 null 时降级 fallback 丢最旧达标', () => {
    const history: CompactHistoryItem[] = [
      hist('user', 'a'.repeat(400)),
      hist('assistant', 'a'.repeat(400)),
      hist('user', 'a'.repeat(400)),
      hist('assistant', 'a'.repeat(400)),
      hist('user', 'newest'),
    ];
    // info 总约 402 token；recentKeep=2：keepStart 对齐 user 边界（索引 3 为 assistant 回滑到 2），
    // info 丢最旧 2 条后剩 [标记, user400, assistant400, newest]——保留窗口以 user 开头不拦腰截断轮次
    const result = compactHistoryForSend(history, { tokenLimit: 200, recentKeep: 2 });
    expect(result.level).toBe('fallback');
    // info 现语义保留：丢最旧后注入压缩标记消息
    expect(result.items).toHaveLength(4);
    expect(result.items[0].role).toBe('user');
    expect(result.items[0].content).toContain('[CONTEXT COMPACTION]');
    expect(result.items[1].content).toBe('a'.repeat(400));
    expect(result.items[3].content).toBe('newest');
    // info 输入数组未被修改（落库原文不变硬性验收）
    expect(history).toHaveLength(5);
    expect(history[0].content).toBe('a'.repeat(400));
  });

  it('用例5：recentKeep 大于总数时不压缩原样返回', () => {
    const history = [hist('user', 'a'.repeat(500)), hist('assistant', 'b'.repeat(500))];
    const result = compactHistoryForSend(history, { tokenLimit: 10, recentKeep: 8 });
    expect(result.level).toBe('none');
    expect(result.items).toBe(history);
  });

  it('用例6：空历史返回 none', () => {
    const result = compactHistoryForSend([], { tokenLimit: 100, recentKeep: 4 });
    expect(result.level).toBe('none');
    expect(result.items).toEqual([]);
  });

  it('estimateHistoryTokens 按 chars/4 启发式向上取整', () => {
    expect(estimateHistoryTokens([])).toBe(0);
    expect(estimateHistoryTokens([hist('user', 'abcd')])).toBe(1);
    // info 5 字符向上取整为 2
    expect(estimateHistoryTokens([hist('user', 'abcde')])).toBe(2);
    // info 多条累加：4 + 8 = 12 字符 → ceil(12/4) = 3
    expect(
      estimateHistoryTokens([hist('user', 'abcd'), hist('assistant', 'abcdefgh')]),
    ).toBe(3);
  });

  it('estimateHistoryTokens 对 image_ref 按图片 low 档固定计入', () => {
    // info 含 2 个 image_ref + 1 个非图片 part：文本 0 token + 2 × 256 = 512
    const withImages: CompactHistoryItem = {
      role: 'user',
      content: '',
      parts: [{ kind: 'image_ref' }, { kind: 'text', text: 'hi' }, { kind: 'image_ref' }],
    };
    expect(estimateHistoryTokens([withImages])).toBe(512);
    // info parts 缺失或非图片 part 不产生图片增量（仅 chars/4）
    expect(estimateHistoryTokens([hist('user', 'abcd')])).toBe(1);
  });

  it('用例3变体：预算裁剪可达标时即使提供 summaryText 也不触发摘要', () => {
    const big = dualToolContent(6000, 100, '早期轮次');
    const history: CompactHistoryItem[] = [
      { role: 'assistant', content: big },
      hist('user', 'u2'),
      hist('assistant', 'a2'),
      hist('user', 'u3'),
      hist('assistant', 'a3'),
      hist('user', 'u4'),
    ];
    const result = compactHistoryForSend(history, {
      tokenLimit: 300,
      recentKeep: 4,
      summaryText: '不应使用的摘要',
    });
    // info L1 裁剪已达标：不消耗摘要，历史条数不变
    expect(result.level).toBe('budget');
    expect(result.items).toHaveLength(6);
    expect(result.summarizedUpTo).toBeUndefined();
  });
});

/** 构建假工具定义（形状仅要求可判等，纯函数不解析内容） */
function fakeTool(desc: string): Record<string, unknown> {
  return { description: desc };
}

/** 构建 MCP 工具集：n 个 mcp__ 前缀工具 + 固定内置工具 */
function mcpToolSet(count: number): Record<string, unknown> {
  const set: Record<string, unknown> = {
    web__search: fakeTool('内置搜索'),
    read_file: fakeTool('内置读取'),
  };
  for (let i = 0; i < count; i += 1) {
    set[`mcp__srv-${i}__tool`] = fakeTool(`MCP 工具 ${i}`);
  }
  return set;
}

/** deferredMcpTools：MCP 工具延迟装配纯函数 */
describe('chatContextCore deferredMcpTools', () => {
  it('用例1：无 MCP 工具原样返回且不注入 tool_search', () => {
    const set = mcpToolSet(0);
    const out = deferredMcpTools(set, { threshold: 10 });
    expect(out.deferred).toBe(false);
    // info 原样返回（同引用）
    expect(out.tools).toBe(set);
  });

  it('用例2：MCP 工具数等于阈值原样返回', () => {
    const set = mcpToolSet(10);
    const out = deferredMcpTools(set, { threshold: 10 });
    expect(out.deferred).toBe(false);
    expect(out.tools).toBe(set);
  });

  it('用例3：超阈值剥离 MCP 工具并注入 tool_search', () => {
    const set = mcpToolSet(12);
    const out = deferredMcpTools(set, { threshold: 10 });
    expect(out.deferred).toBe(true);
    // info 全部 mcp__ 工具被剥离
    const remainMcp = Object.keys(out.tools).filter((k) => k.startsWith('mcp__'));
    expect(remainMcp).toHaveLength(0);
    // info 注入 tool_search 发现工具
    expect(Object.keys(out.tools)).toContain('tool_search');
    // info 内置工具保留
    expect(Object.keys(out.tools)).toContain('web__search');
    expect(Object.keys(out.tools)).toContain('read_file');
  });

  it('用例4：超阈值时 discovered 名单内的 MCP 工具保留', () => {
    const set = mcpToolSet(11);
    const keep = 'mcp__srv-0__tool';
    const out = deferredMcpTools(set, { threshold: 10, discovered: [keep] });
    expect(out.deferred).toBe(true);
    // info 仅 discovered 名单内的 MCP 工具保留，其余剥离
    const remainMcp = Object.keys(out.tools).filter((k) => k.startsWith('mcp__'));
    expect(remainMcp).toEqual([keep]);
    expect(Object.keys(out.tools)).toContain('tool_search');
  });

  it('用例5：内置工具（非 mcp__ 前缀）永不被剥离', () => {
    const set: Record<string, unknown> = {
      web__search: fakeTool('搜索'),
      web__fetch: fakeTool('抓取'),
      memory_read: fakeTool('记忆'),
      read_file: fakeTool('读取'),
      write_file: fakeTool('写入'),
      mcp__x__a: fakeTool('a'),
      mcp__x__b: fakeTool('b'),
    };
    const out = deferredMcpTools(set, { threshold: 1 });
    expect(out.deferred).toBe(true);
    // info 所有非 mcp__ 前缀工具全部保留
    for (const builtin of ['web__search', 'web__fetch', 'memory_read', 'read_file', 'write_file']) {
      expect(out.tools[builtin]).toBeDefined();
    }
    expect(out.tools['mcp__x__a']).toBeUndefined();
    expect(out.tools['mcp__x__b']).toBeUndefined();
  });
});

/** shouldRegenerateSummary：跨轮摘要缓存复用判定纯函数 */
describe('chatContextCore shouldRegenerateSummary', () => {
  it('用例1：无缓存时需要重新生成摘要', () => {
    const history = [hist('user', 'a'.repeat(100)), hist('assistant', 'b'.repeat(100))];
    expect(shouldRegenerateSummary(undefined, history, 1000)).toBe(true);
  });

  it('用例2：缓存存在且新增内容不过量时复用缓存（false）', () => {
    // info 历史共 6 条，前 2 条已被摘要覆盖（基线 summarizedUpTo=2）
    const history: Array<{ role: 'user' | 'assistant'; content: string }> = [
      hist('user', '旧1'),
      hist('assistant', '旧2'),
      hist('user', '近3'),
      hist('assistant', '近4'),
      hist('user', '近5'),
      hist('assistant', '近6'),
    ];
    // info 缓存摘要 40 字符 ≈ 10 token；新增区间（索引 2..5）共 8 字符 ≈ 2 token
    const cache: SummaryCache = {
      summarizedUpTo: 2,
      lastSummary: '摘'.repeat(40),
      lastSummaryAt: Date.now(),
    };
    // info 新增 2 + 缓存摘要 10 = 12 token ≤ tokenLimit 20：复用缓存
    expect(shouldRegenerateSummary(cache, history, 20)).toBe(false);
  });

  it('用例3：新增内容巨量导致"缓存摘要+新增"超限时需要重新生成（true）', () => {
    // info 前 2 条为已摘要旧区间，其后新增巨量内容
    const history: Array<{ role: 'user' | 'assistant'; content: string }> = [
      hist('user', '旧1'),
      hist('assistant', '旧2'),
      hist('user', 'x'.repeat(800)),
      hist('assistant', 'x'.repeat(800)),
    ];
    // info 缓存摘要 40 字符 ≈ 10 token；新增区间（索引 2..3）1600 字符 ≈ 400 token
    const cache: SummaryCache = {
      summarizedUpTo: 2,
      lastSummary: '摘'.repeat(40),
      lastSummaryAt: Date.now(),
    };
    // info 新增 400 + 缓存摘要 10 = 410 token > tokenLimit 300：需要重新生成
    expect(shouldRegenerateSummary(cache, history, 300)).toBe(true);
  });

  it('用例4：基线错位（summarizedUpTo 指向已删除的消息）强制重新生成（true）', () => {
    // info 历史 4 条，但缓存基线 10 已超出历史长度（重发截断后缓存未失效的防御场景）
    const history: Array<{ role: 'user' | 'assistant'; content: string }> = [
      hist('user', '新1'),
      hist('assistant', '新2'),
      hist('user', '新3'),
      hist('assistant', '新4'),
    ];
    const cache: SummaryCache = {
      summarizedUpTo: 10,
      lastSummary: '摘'.repeat(40),
      lastSummaryAt: Date.now(),
    };
    expect(shouldRegenerateSummary(cache, history, 20)).toBe(true);
  });
});
