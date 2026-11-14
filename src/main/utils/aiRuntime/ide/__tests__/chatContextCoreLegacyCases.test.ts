/**
 * chatContextCore 历史断言归档（仅供追溯，不新增用例）
 *
 * 治理口径（T6.5）：`chatContextCore` 的唯一真源测试为
 * `ide/chat/__tests__/chatContextCore.test.ts`；本文件保留历史断言，避免历史覆盖丢失。
 * 新增用例一律写入真源文件；本文件中的用例按模块归属逐条迁移后即可下线。
 */
import {
  applySupersededReadPruning,
  applyTurnToolResultBudget,
  computeCompactTokenLimit,
  computeHistoryToolResultBudgetTokens,
  deferredMcpTools,
  estimateHistoryTokens,
  estimateHistoryTokensAnchored,
  expandRuleImports,
  compactHistoryForSend,
  HISTORY_TOOL_RESULT_BUDGET_RATIO,
  LAST_TOOL_RESULT_MAX_CHARS,
  shouldRegenerateSummary,
  SUPERSEDED_READ_PLACEHOLDER,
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

  it('结构化消息：最新结果超单条硬上限时尾部截断（防单结果撑爆请求体）', () => {
    // info 40 万字符的单一结果（预算 40000 内不会被整体替换路径命中，但超单条上限）
    const raw = structuredContent(400_000);
    const out = applyTurnToolResultBudget(raw, 40_000);
    const p = parseAgentAssistantPayload(out)!;
    const result = (p.parts[1] as { result: string }).result;
    // info 截断后总长恒 ≤ 单条硬上限（80k 字符；幂等：重复压缩不再变化）
    expect(result.length).toBeLessThanOrEqual(LAST_TOOL_RESULT_MAX_CHARS);
    expect(result).toContain('truncated');
  });

  it('旧 XML 消息：最新结果超单条硬上限同样尾部截断', () => {
    const huge = 'x'.repeat(400_000);
    const content = `<tool_result tool="big" success="true">${huge}</tool_result>\n`;
    const out = applyTurnToolResultBudget(content, 40_000);
    // info 正文按单条硬上限截断（允许容器标签开销），不再保留 40 万字符原文
    expect(out.length).toBeLessThan(huge.length);
    expect(out.length).toBeLessThanOrEqual(LAST_TOOL_RESULT_MAX_CHARS + 200);
    expect(out).toContain('truncated');
  });

  it('最新结果未超单条上限时保持原样', () => {
    const raw = structuredContent(5_000);
    expect(applyTurnToolResultBudget(raw, 40_000)).toBe(raw);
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
    // info CJK 加权口径下每条 2 字符 ≈ 2 token，全量 12 > tokenLimit 10 触发压缩；
    // info tokenLimit 同时决定 retainBudget（×40% = 4），恰好容纳 recentKeep=2 条 → 压缩区间 0..3；
    // info 预算裁剪无工具结果可裁，设计优先级：summaryText 非空即走 L2 摘要替换，不再降级丢最旧
    const result = compactHistoryForSend(history, {
      tokenLimit: 10,
      recentKeep: 2,
      summaryText: '这是历史摘要',
    });
    expect(result.level).toBe('summary');
    // info 前段（索引 0..3）替换为单条 user 摘要消息
    expect(result.items).toHaveLength(3);
    expect(result.items[0].role).toBe('user');
    // info 摘要以回注模板下发：正文包在 <summary> 边界内，并附「禁止重复已有工作」硬约束。
    // info 不做整串精确匹配——模板文案会随措辞调整，断言关键结构即可。
    expect(result.items[0].content).toContain('这是历史摘要');
    expect(result.items[0].content).toContain('<summary>');
    expect(result.items[0].content).toContain('</summary>');
    expect(result.items[0].content).toContain('禁止重复');
    // info 最近 recentKeep 条保留原文
    expect(result.items[1].content).toBe('近5');
    expect(result.items[2].content).toBe('近6');
    // info summarizedUpTo 为摘要覆盖条数（新语义，采用 SummaryCache 基线）：压缩区间 0..keepStart 共 4 条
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
    // info 总约 402 token；recentKeep=2：keepStart 采用 user 边界（索引 3 为 assistant 回滑到 2），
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
      lastSummary: 's'.repeat(40),
      lastSummaryAt: Date.now(),
    };
    // info 新增 2 + 缓存摘要 10 = 12 token ≤ tokenLimit 20：复用缓存
    expect(shouldRegenerateSummary(cache, history, 20)).toBe(false);
  });

  it('用例2变体：CJK 摘要按 1 token/字计，40 字摘要即已超 20 token 上限需重新生成', () => {
    // info 中文摘要按 1 token/字（而非 chars/4）计量：40 字 = 40 token
    // info 若沿用 chars/4 会低估 4 倍，导致中文会话迟迟不重新生成摘要
    const history: Array<{ role: 'user' | 'assistant'; content: string }> = [
      hist('user', '旧1'),
      hist('assistant', '旧2'),
      hist('user', '近3'),
    ];
    const cache: SummaryCache = {
      summarizedUpTo: 2,
      lastSummary: '摘'.repeat(40),
      lastSummaryAt: Date.now(),
    };
    // info 缓存摘要 40 token 本身已超 tokenLimit 20：必须重新生成
    expect(shouldRegenerateSummary(cache, history, 20)).toBe(true);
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

  it('用例5：空历史无需摘要（无缓存也不触发空跑生成）', () => {
    // info 空历史无内容可摘要：判定复用（false），由调用方跳过 LLM 摘要生成
    expect(shouldRegenerateSummary(undefined, [], 1000)).toBe(false);
  });

  it('用例6：空历史且基线错位仍无需摘要（不因越界基线触发空跑生成）', () => {
    // info 空历史下任何基线都越界：但无内容可摘要，禁止对空区间发起 LLM 摘要
    const cache: SummaryCache = {
      summarizedUpTo: 10,
      lastSummary: '摘'.repeat(40),
      lastSummaryAt: Date.now(),
    };
    expect(shouldRegenerateSummary(cache, [], 20)).toBe(false);
  });
});

/** computeCompactTokenLimit：触发线取窗口 85%（窗口−15% 预留，无比例上限收紧） */
describe('chatContextCore computeCompactTokenLimit 触发比例', () => {
  it('大窗口（1M）：触发线 = 有效窗口 − 预留（≈ 85% 窗口）', () => {
    // info 1M：effective 1M（无输出预留），reserve = max(150k, 16.384k) = 150k → 850k
    expect(computeCompactTokenLimit(1_000_000)).toBe(850_000);
  });

  it('中窗口（128K）：触发线 = 窗口 − 15% 预留', () => {
    // info 128k：reserve = max(19.2k, 16.384k) = 19.2k → 108.8k
    expect(computeCompactTokenLimit(128_000)).toBe(108_800);
  });

  it('小窗口（32K）：受 reserve 绝对下限约束（预留 16384 高于窗口 15%）', () => {
    // info 32k：effective 32k，reserve = max(32k×15% = 4.8k, 16.384k) = 16.384k
    // info → 窗口−reserve = 15.616k；无比例上限收紧 → 取 15.616k
    // info 预留后仍高于最小压缩预算下限（2048），故不触发小窗口比例回退
    expect(computeCompactTokenLimit(32_000)).toBe(15_616);
  });

  it('摘要输出预留从窗口扣除后再计触发线', () => {
    // info maxOutput 20k：effective 180k → reserve = max(27k, 16.384k) = 27k → 153k
    expect(computeCompactTokenLimit(200_000, 20_000)).toBe(153_000);
  });

  it('结果不低于最小压缩下限', () => {
    expect(computeCompactTokenLimit(4_000)).toBeGreaterThanOrEqual(2_048);
  });
});

/** 跨轮工具结果总预算（有效窗口 × 15%，token 口径）：压缩区内从最旧裁剪 */
describe('chatContextCore 跨轮工具结果总预算', () => {
  /** 构建旧区（压缩区内）n 条各含大结果的结构化消息 + 尾部 recentKeep 条豁免消息 */
  function buildHistory(oldCount: number, perResultChars: number): CompactHistoryItem[] {
    const items: CompactHistoryItem[] = [];
    for (let i = 0; i < oldCount; i += 1) {
      items.push({ role: 'user', content: `旧问题${i}` });
      items.push({ role: 'assistant', content: structuredContent(perResultChars, `旧回答${i}`) });
    }
    // info 尾部 8 条（recentKeep 默认）豁免区：含一条大结果消息也不应被裁
    items.push({ role: 'user', content: '近1' });
    items.push({ role: 'assistant', content: structuredContent(perResultChars, '近回答1') });
    for (let i = 0; i < 3; i += 1) {
      items.push({ role: 'user', content: `近问题${i}` });
      items.push({ role: 'assistant', content: `近回答${i}` });
    }
    return items;
  }

  /** 构建尾部豁免区 8 条（首条为 user，保证 keepStart 落在轮次边界） */
  function exemptTail(): CompactHistoryItem[] {
    return [
      { role: 'user', content: '近1' },
      { role: 'assistant', content: '近回答1' },
      { role: 'user', content: '近问题1' },
      { role: 'assistant', content: '近回答2' },
      { role: 'user', content: '近问题2' },
      { role: 'assistant', content: '近回答3' },
      { role: 'user', content: '近问题3' },
      { role: 'assistant', content: '近回答4' },
    ];
  }

  it('旧区结果超总预算：从最旧开始整条替换，预算内即停，豁免区不动', () => {
    // info 3 条旧消息各 28k 字符（每条约 7k token），合计 21k token > 预算 10k → 前两条被整条替换
    // info 初始估算约 28.2k 超 tokenLimit 20k，跨轮预算裁剪后达标返回 budget
    // info（28k < 80k 单条硬上限，不触发单条截断路径）
    const history = buildHistory(3, 28_000);
    const snapshot = history.map((h) => h.content);
    const result = compactHistoryForSend(history, {
      tokenLimit: 20_000,
      recentKeep: 8,
      toolResultBudgetTokens: 10_000,
    });
    // info 全局预算裁剪后已回到 tokenLimit 内：level=budget 收尾，不再降级丢条
    expect(result.level).toBe('budget');
    // info 条数不变（替换不删除）
    expect(result.items).toHaveLength(history.length);
    const old0 = parseAgentAssistantPayload(result.items[1].content)!;
    const old1 = parseAgentAssistantPayload(result.items[3].content)!;
    const old2 = parseAgentAssistantPayload(result.items[5].content)!;
    // info 第 1、2 条旧结果被替换为折叠占位（[Output truncated - N tokens]）
    expect((old0.parts[1] as { result: string }).result).toContain('[Output truncated - ');
    expect((old1.parts[1] as { result: string }).result).toContain('[Output truncated - ');
    // info 第 3 条旧结果（替换后恰在预算内）保留原文
    expect((old2.parts[1] as { result: string }).result).toBe('x'.repeat(28_000));
    // info 豁免区（尾部 recentKeep）大结果原文保留
    const recentAssistant = result.items[result.items.length - 7].content;
    const recentPayload = parseAgentAssistantPayload(recentAssistant)!;
    expect((recentPayload.parts[1] as { result: string }).result).toBe('x'.repeat(28_000));
    // info 输入数组未被修改（落库原文不变硬性验收）
    expect(history.map((h) => h.content)).toEqual(snapshot);
  });

  it('旧区结果合计在预算内：不裁剪（level none 原样返回）', () => {
    // info 1 条 10k 字符 ≈ 2.5k token < 预算 20k
    const history = buildHistory(1, 10_000);
    const result = compactHistoryForSend(history, {
      tokenLimit: Number.MAX_SAFE_INTEGER,
      recentKeep: 8,
      toolResultBudgetTokens: 20_000,
    });
    expect(result.level).toBe('none');
    expect(result.items).toBe(history);
  });

  it('裁剪结果确定性：同输入两次运行输出逐字节一致（前缀缓存稳定性前提）', () => {
    const history = buildHistory(4, 30_000);
    const options = { tokenLimit: 20_000, recentKeep: 8, toolResultBudgetTokens: 10_000 };
    const a = compactHistoryForSend(history, options);
    const b = compactHistoryForSend(history, options);
    // info 先确认确实发生裁剪，避免退化为「两边都原样」的空断言
    expect(a.level).toBe('budget');
    expect(a.items.map((h) => h.content)).toEqual(b.items.map((h) => h.content));
  });

  it('已占位条目不再被替换（幂等收敛：第二轮起前缀字节严格稳定）', () => {
    // info 第一轮：3×28k 字符（约 21k token）超 15k 预算 → 裁掉最旧 1 条，剩 2 条原文合计约 14k
    // info 初始估算约 28.2k 超 tokenLimit 25k，裁剪最旧一条后达标返回 budget
    const history = buildHistory(3, 28_000);
    const options = { tokenLimit: 25_000, recentKeep: 8, toolResultBudgetTokens: 15_000 };
    const round1 = compactHistoryForSend(history, options);
    expect(round1.level).toBe('budget');
    // info 第二轮输入为第一轮输出（含占位）：占位条目跳过计量，2 条原文合计 = 预算内 → 不再裁剪
    const round2 = compactHistoryForSend(round1.items, options);
    expect(round2.level).toBe('none');
    // info 前缀字节严格一致：占位文本冻结，不再滚动
    expect(round2.items.map((h) => h.content)).toEqual(round1.items.map((h) => h.content));
  });

  it('旧 XML 格式消息同样受跨轮总预算约束', () => {
    // info 每条 45k 字符 ≈ 11.25k token：预算 12k 时最旧一条被裁、第二条保留（45k < 80k 单条硬上限不干扰）
    // info 初始估算约 22.6k 超 tokenLimit 20k，裁剪最旧一条后达标返回 budget
    const xmlOld = `<tool_result tool="read_file" success="true">${'x'.repeat(45_000)}</tool_result>\n`;
    const history: CompactHistoryItem[] = [
      { role: 'user', content: 'q1' },
      { role: 'assistant', content: xmlOld },
      { role: 'user', content: 'q2' },
      { role: 'assistant', content: xmlOld },
      ...exemptTail(),
    ];
    const result = compactHistoryForSend(history, {
      tokenLimit: 20_000,
      recentKeep: 8,
      toolResultBudgetTokens: 12_000,
    });
    expect(result.level).toBe('budget');
    // info 最旧一条 XML 结果被替换为 budget-trimmed 占位，第二条保留
    expect(result.items[1].content).toContain('budget-trimmed');
    expect(result.items[3].content).toContain('x'.repeat(45_000));
  });

  it('CJK 结果按 1 token/字 计量（预算口径与字符数解耦）', () => {
    // info 2.5 万 CJK 字符 = 2.5 万 token；同长英文按 chars/4 = 6250 token
    const cjkBody = '中'.repeat(25_000);
    expect(estimateHistoryTokens([{ role: 'assistant', content: cjkBody }])).toBe(25_000);
    expect(estimateHistoryTokens([{ role: 'assistant', content: 'x'.repeat(25_000) }])).toBe(6_250);
    // info 预算 24_999 低于 CJK 结果 token 数：最旧一条被裁
    const cjk = `<tool_result tool="read_file" success="true">${cjkBody}</tool_result>\n`;
    const history: CompactHistoryItem[] = [
      { role: 'user', content: 'q1' },
      { role: 'assistant', content: cjk },
      ...exemptTail(),
    ];
    const trimmed = compactHistoryForSend(history, {
      tokenLimit: 20_000,
      recentKeep: 8,
      toolResultBudgetTokens: 24_999,
    });
    expect(trimmed.level).toBe('budget');
    expect(trimmed.items[1].content).toContain('budget-trimmed');
  });

  it('预算比例：有效窗口 × 15%，随窗口伸缩（替代原固定 80k 字符）', () => {
    expect(HISTORY_TOOL_RESULT_BUDGET_RATIO).toBe(0.15);
    // info 200k 窗口扣 20k 输出预留 → 有效 180k × 15% = 27k
    expect(computeHistoryToolResultBudgetTokens(200_000, 20_000)).toBe(27_000);
    expect(computeHistoryToolResultBudgetTokens(128_000)).toBe(19_200);
    expect(computeHistoryToolResultBudgetTokens(1_000_000)).toBe(150_000);
    // info 小窗口同样按比例收紧（32k → 4.8k；4k → 600）
    expect(computeHistoryToolResultBudgetTokens(32_000)).toBe(4_800);
    expect(computeHistoryToolResultBudgetTokens(4_000)).toBe(600);
  });
});

/** 构建含单条工具块的结构化历史条目（工具名/参数/结果/成败/调用 id 可定制） */
function toolMsg(
  name: string,
  args: Record<string, unknown>,
  result: string,
  success = true,
  toolUseId = 'c1',
): CompactHistoryItem {
  return {
    role: 'assistant',
    content: stringifyAgentAssistantPayload({
      _asyncAssistant: 1,
      v: 1,
      parts: [{ type: 'tool', toolUseId, name, args, result, success }],
    }),
  };
}

/** applySupersededReadPruning：superseded read 工具结果裁剪（与 IDE supersede 语义一致） */
describe('chatContextCore applySupersededReadPruning', () => {
  it('用例1：同路径多读，除最新外旧结果替换为占位，最新读保留', () => {
    const history = [
      toolMsg('read_file', { relPath: 'src/a.ts' }, 'a'.repeat(500)),
      toolMsg('read_file', { relPath: 'src/a.ts' }, 'b'.repeat(500), true, 'c2'),
      toolMsg('read_file', { relPath: 'src/a.ts' }, 'c'.repeat(500), true, 'c3'),
    ];
    const out = applySupersededReadPruning(history);
    // info 旧读与中间读整条替换为占位，最新读原文保留
    expect(
      (parseAgentAssistantPayload(out[0].content)!.parts[0] as { result: string }).result,
    ).toBe(SUPERSEDED_READ_PLACEHOLDER);
    expect(
      (parseAgentAssistantPayload(out[1].content)!.parts[0] as { result: string }).result,
    ).toBe(SUPERSEDED_READ_PLACEHOLDER);
    expect(
      (parseAgentAssistantPayload(out[2].content)!.parts[0] as { result: string }).result,
    ).toBe('c'.repeat(500));
  });

  it('用例2：offset/limit 分页变体同路径同样被新读覆盖（按 relPath 归一化去重）', () => {
    const history = [
      toolMsg('read_file', { relPath: 'src/a.ts', offset: 1, limit: 100 }, 'a'.repeat(500)),
      toolMsg('read_file', { relPath: 'src/a.ts' }, 'b'.repeat(500), true, 'c2'),
    ];
    const out = applySupersededReadPruning(history);
    expect(
      (parseAgentAssistantPayload(out[0].content)!.parts[0] as { result: string }).result,
    ).toBe(SUPERSEDED_READ_PLACEHOLDER);
    expect(
      (parseAgentAssistantPayload(out[1].content)!.parts[0] as { result: string }).result,
    ).toBe('b'.repeat(500));
  });

  it('用例3：不同路径互不影响，单次读不裁（原引用返回）', () => {
    const history = [
      toolMsg('read_file', { relPath: 'src/a.ts' }, 'a'.repeat(500)),
      toolMsg('read_file', { relPath: 'src/b.ts' }, 'b'.repeat(500), true, 'c2'),
    ];
    expect(applySupersededReadPruning(history)).toBe(history);
    const single = [history[0]];
    expect(applySupersededReadPruning(single)).toBe(single);
  });

  it('用例4：短结果（≤200 字符）不裁，太短替换无收益', () => {
    const history = [
      toolMsg('read_file', { relPath: 'src/a.ts' }, 'a'.repeat(200)),
      toolMsg('read_file', { relPath: 'src/a.ts' }, 'b'.repeat(500), true, 'c2'),
    ];
    expect(applySupersededReadPruning(history)).toBe(history);
  });

  it('用例5：配对保护——仅替换 result，toolUseId/name/args 恒不变', () => {
    const history = [
      toolMsg('read_file', { relPath: 'src/a.ts' }, 'a'.repeat(500), true, 'keep-id'),
      toolMsg('read_file', { relPath: 'src/a.ts' }, 'b'.repeat(500), true, 'c2'),
    ];
    const out = applySupersededReadPruning(history);
    const part = parseAgentAssistantPayload(out[0].content)!.parts[0];
    expect(part).toMatchObject({
      type: 'tool',
      toolUseId: 'keep-id',
      name: 'read_file',
      args: { relPath: 'src/a.ts' },
    });
    expect((part as { result: string }).result).toBe(SUPERSEDED_READ_PLACEHOLDER);
  });

  it('用例6：无参数（args 缺 relPath/path）跳过不裁（错误配对保护）', () => {
    const history = [
      toolMsg('read_file', {}, 'a'.repeat(500)),
      toolMsg('read_file', { relPath: 'src/a.ts' }, 'b'.repeat(500), true, 'c2'),
    ];
    // info 旧读缺路径参数无法归组：整体跳过
    expect(applySupersededReadPruning(history)).toBe(history);
  });

  it('用例7：失败读既不覆盖旧读也不被裁（重读失败时旧内容仍是模型唯一可见内容）', () => {
    // info 旧成功读 + 新失败读：失败读不作为最新读，旧成功读保留
    const failNew = [
      toolMsg('read_file', { relPath: 'src/a.ts' }, 'a'.repeat(500)),
      toolMsg('read_file', { relPath: 'src/a.ts' }, 'error: boom', false, 'c2'),
    ];
    expect(applySupersededReadPruning(failNew)).toBe(failNew);
    // info 旧失败读 + 新成功读：失败读不参与归组，无裁剪发生
    const failOld = [
      toolMsg('read_file', { relPath: 'src/a.ts' }, 'error: boom', false),
      toolMsg('read_file', { relPath: 'src/a.ts' }, 'b'.repeat(500), true, 'c2'),
    ];
    expect(applySupersededReadPruning(failOld)).toBe(failOld);
  });

  it('用例8：IDE read 工具（path 参数）同样生效，反斜杠路径归一化归组', () => {
    const history = [
      toolMsg('read', { path: 'src\\a.ts' }, 'a'.repeat(500)),
      toolMsg('read', { path: 'src/a.ts' }, 'b'.repeat(500), true, 'c2'),
    ];
    const out = applySupersededReadPruning(history);
    expect(
      (parseAgentAssistantPayload(out[0].content)!.parts[0] as { result: string }).result,
    ).toBe(SUPERSEDED_READ_PLACEHOLDER);
    expect(
      (parseAgentAssistantPayload(out[1].content)!.parts[0] as { result: string }).result,
    ).toBe('b'.repeat(500));
  });

  it('用例9：非 read 工具与旧 XML 消息跳过（无法可靠配对），不误伤', () => {
    const xml = `<tool_result tool="read_file" success="true">${'x'.repeat(500)}</tool_result>\n`;
    const history: CompactHistoryItem[] = [
      { role: 'assistant', content: xml },
      toolMsg('grep', { pattern: 'x' }, 'y'.repeat(500), true, 'c2'),
      toolMsg('read_file', { relPath: 'src/a.ts' }, 'a'.repeat(500), true, 'c3'),
    ];
    // info XML 与 grep 均不参与归组：仅一条可归组 read → 原引用返回
    expect(applySupersededReadPruning(history)).toBe(history);
  });

  it('用例10：幂等——裁剪输出回喂不再变化（原引用返回，前缀字节稳定）', () => {
    const history = [
      toolMsg('read_file', { relPath: 'src/a.ts' }, 'a'.repeat(500)),
      toolMsg('read_file', { relPath: 'src/a.ts' }, 'b'.repeat(500), true, 'c2'),
    ];
    const round1 = applySupersededReadPruning(history);
    const round2 = applySupersededReadPruning(round1);
    expect(round2).toBe(round1);
  });
});

/** 压缩集成：superseded read 裁剪仅在压缩已触发时执行（不单独触发） */
describe('chatContextCore 压缩集成 superseded read', () => {
  /** 构建同路径两次读取的历史（旧读在压缩区，最新读在保留区） */
  function readHistory(): CompactHistoryItem[] {
    return [
      toolMsg('read_file', { relPath: 'src/a.ts' }, 'a'.repeat(2000)),
      { role: 'user', content: 'q1' },
      toolMsg('read_file', { relPath: 'src/a.ts' }, 'b'.repeat(2000), true, 'c2'),
      { role: 'user', content: 'q2' },
      { role: 'assistant', content: '收尾回答' },
    ];
  }

  it('压缩未触发：尾部 superseded read 仍按缓存感知窗口回收', () => {
    const history = readHistory();
    const result = compactHistoryForSend(history, { tokenLimit: 2000, recentKeep: 4 });
    expect(result.level).toBe('budget');
    expect(result.items).not.toBe(history);
    // info 尾部小后缀的旧读被占位，最新读保留
    expect(
      (parseAgentAssistantPayload(result.items[0].content)!.parts[0] as { result: string })
        .result,
    ).toBe(SUPERSEDED_READ_PLACEHOLDER);
    expect(
      (parseAgentAssistantPayload(result.items[2].content)!.parts[0] as { result: string })
        .result,
    ).toBe('b'.repeat(2000));
  });

  it('压缩触发：补充裁剪生效，旧读占位后达标返回 budget，最新读保留', () => {
    const history = readHistory();
    const snapshot = history.map((h) => h.content);
    // info 原始约 1050 token > 900：跨轮预算（默认 20k）与单轮预算（40k）均不动，
    // info superseded 裁剪把旧读替换为占位后达标 → budget 级即为终点
    const result = compactHistoryForSend(history, { tokenLimit: 900, recentKeep: 4 });
    expect(result.level).toBe('budget');
    expect(
      (parseAgentAssistantPayload(result.items[0].content)!.parts[0] as { result: string })
        .result,
    ).toBe(SUPERSEDED_READ_PLACEHOLDER);
    expect(
      (parseAgentAssistantPayload(result.items[2].content)!.parts[0] as { result: string })
        .result,
    ).toBe('b'.repeat(2000));
    // info 输入数组未被修改（落库原文不变硬性验收）
    expect(history.map((h) => h.content)).toEqual(snapshot);
  });

  it('裁剪输出回喂：占位不再滚动，前缀字节严格稳定', () => {
    const options = { tokenLimit: 900, recentKeep: 4 };
    const round1 = compactHistoryForSend(readHistory(), options);
    expect(round1.level).toBe('budget');
    // info 回喂后未超限：不再发生任何替换，字节严格一致
    const round2 = compactHistoryForSend(round1.items, options);
    expect(round2.level).toBe('none');
    expect(round2.items.map((h) => h.content)).toEqual(round1.items.map((h) => h.content));
  });
});

/** estimateHistoryTokensAnchored：usage 锚定历史估算（IDE「usage 锚 + 尾部计数」同构） */
describe('chatContextCore estimateHistoryTokensAnchored', () => {
  it('无锚消息回退纯本地估算', () => {
    const history: CompactHistoryItem[] = [
      { role: 'user', content: 'hello world this is a long sentence' },
    ];
    expect(estimateHistoryTokensAnchored(history)).toBe(
      estimateHistoryTokens(history),
    );
  });

  it('有锚：锚 inputTokens（总量）+ 锚消息起尾部本地计数', () => {
    const anchorMsg: CompactHistoryItem = {
      role: 'assistant',
      content: 'ok',
      usage: { inputTokens: 1000, cacheReadTokens: 500, cacheWriteTokens: 100 },
    };
    const tail: CompactHistoryItem[] = [{ role: 'user', content: 'a'.repeat(40) }];
    const history: CompactHistoryItem[] = [
      { role: 'user', content: 'early' },
      anchorMsg,
      ...tail,
    ];
    // info AI SDK inputTokens 已是总量（含 cacheRead/cacheWrite），锚基 = 1000（不再叠加 500+100）
    const anchored = 1000 + estimateHistoryTokens([anchorMsg, ...tail]);
    expect(estimateHistoryTokensAnchored(history)).toBe(anchored);
  });

  it('取最后一条锚（多条 usage 取最新）', () => {
    const history: CompactHistoryItem[] = [
      {
        role: 'assistant',
        content: 'old',
        usage: { inputTokens: 9999, cacheReadTokens: 0, cacheWriteTokens: 0 },
      },
      { role: 'user', content: 'mid' },
      {
        role: 'assistant',
        content: 'new',
        usage: { inputTokens: 2000, cacheReadTokens: 0, cacheWriteTokens: 0 },
      },
      { role: 'user', content: 'tail' },
    ];
    expect(estimateHistoryTokensAnchored(history)).toBe(
      2000 + estimateHistoryTokens([history[2], history[3]]),
    );
  });

  it('usage 值非正数视为无锚回退', () => {
    const history: CompactHistoryItem[] = [
      {
        role: 'assistant',
        content: 'bad',
        usage: { inputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 },
      },
    ];
    expect(estimateHistoryTokensAnchored(history)).toBe(
      estimateHistoryTokens(history),
    );
  });
});

/** expandRuleImports：规则文件 @import 递归展开（IDE at-imports 同语义） */
describe('chatContextCore expandRuleImports', () => {
  /** 构造内存 loader（absPath → 内容；未命中 null） */
  const mkLoader =
    (files: Record<string, string>) =>
    (p: string): string | null =>
      p in files ? files[p] : null;

  it('行首与空白后 @token 展开，内容内联替换', () => {
    const files = {
      'D:/w/a.md': 'A\n@b.md\n',
      'D:/w/b.md': 'B-body',
    };
    const out = expandRuleImports(files['D:/w/a.md'], 'D:/w', mkLoader(files));
    expect(out).toBe('A\nB-body\n');
  });

  it('相对导入以导入文件自身目录为基准（递归展开）', () => {
    const files = {
      'D:/w/a.md': '@sub/b.md',
      'D:/w/sub/b.md': 'SUB @c.md',
      'D:/w/sub/c.md': 'C-body',
    };
    const out = expandRuleImports(files['D:/w/a.md'], 'D:/w', mkLoader(files));
    expect(out).toBe('SUB C-body');
  });

  it('邮箱等散文不展开（@ 前非空白/行首）', () => {
    const out = expandRuleImports('contact user@example.com', 'D:/w', () => null);
    expect(out).toBe('contact user@example.com');
  });

  it('fenced code block 内不展开', () => {
    const content = '```\n@b.md\n```';
    const out = expandRuleImports(content, 'D:/w', mkLoader({ 'D:/w/b.md': 'X' }));
    expect(out).toBe(content);
  });

  it('inline code span 内不展开', () => {
    const out = expandRuleImports('run `@b.md` now', 'D:/w', mkLoader({ 'D:/w/b.md': 'X' }));
    expect(out).toBe('run `@b.md` now');
  });

  it('循环引用静默跳过（保留原 token）', () => {
    const files = {
      'D:/w/a.md': 'A\n@b.md',
      'D:/w/b.md': 'B\n@a.md',
    };
    const out = expandRuleImports(
      files['D:/w/a.md'],
      'D:/w',
      mkLoader(files),
      0,
      new Set(),
      'D:/w/a.md',
    );
    expect(out).toContain('A');
    expect(out).toContain('B');
    expect(out).toContain('@a.md');
  });

  it('缺失目标保留原 @token', () => {
    const out = expandRuleImports('@missing.md', 'D:/w', () => null);
    expect(out).toBe('@missing.md');
  });

  it('深度上限 5：第 6 跳不再展开', () => {
    const files: Record<string, string> = {};
    for (let i = 1; i <= 7; i += 1) {
      files[`D:/w/f${i}.md`] = `F${i}\n@f${i + 1}.md`;
    }
    const out = expandRuleImports(files['D:/w/f1.md'], 'D:/w', mkLoader(files));
    expect(out).toContain('F5');
    expect(out).not.toContain('F6');
    expect(out).toContain('@f6.md');
  });

  it('尾随标点保留在替换文本之后', () => {
    const files = {
      'D:/w/a.md': 'see @b.md.',
      'D:/w/b.md': 'BODY',
    };
    const out = expandRuleImports(files['D:/w/a.md'], 'D:/w', mkLoader(files));
    expect(out).toBe('see BODY.');
  });
});
