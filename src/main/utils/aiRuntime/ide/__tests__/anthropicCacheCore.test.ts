// src/main/utils/aiRuntime/ide/__tests__/anthropicCacheCore.test.ts
import {
  applyAnthropicCacheBreakpoints,
  CACHE_DECIMATION_INTERVAL,
  markLastToolCacheBreakpoint,
  selectCacheBreakpointIndexes,
  type CacheBreakpointMessage,
} from '../chat/anthropicCacheCore';

/** 构建 user 消息 */
const u = (i: number): CacheBreakpointMessage => ({ role: 'user', content: `u${i}` });

/** 构建 assistant 消息 */
const a = (i: number): CacheBreakpointMessage => ({ role: 'assistant', content: `a${i}` });

/** cache 断点选择纯函数 */
describe('selectCacheBreakpointIndexes', () => {
  it('短会话（不足 15 turn）：stable-prefix 主断点 + 尾部候选，共 2 个', () => {
    const msgs = [u(0), a(0), u(1), a(1), u(2)];
    const idx = selectCacheBreakpointIndexes(msgs);
    // info stable-prefix = 尾部前第二条非 assistant = u(1) idx 2；尾部 = u(2) idx 4
    expect(idx).toEqual([2, 4]);
  });

  it('达到 15 个 user turn：最新 decimation 锚点入选', () => {
    const msgs: CacheBreakpointMessage[] = [];
    for (let i = 0; i < 16; i += 1) {
      msgs.push(u(i), a(i));
    }
    const idx = selectCacheBreakpointIndexes(msgs);
    // info 16 个 user turn → 达标 15 → 锚点为第 15 个 turn 的 u(14) idx 28；
    // info stable-prefix = 倒数第二条非 assistant = u(14) idx 28（与锚点重合去重）；尾部 = u(15) idx 30
    expect(idx).toContain(28);
    expect(idx[idx.length - 1]).toBe(30);
    expect(idx.length).toBe(2);
  });

  it('间隔不足（14 turn）不产生锚点', () => {
    const msgs: CacheBreakpointMessage[] = [];
    for (let i = 0; i < 14; i += 1) {
      msgs.push(u(i), a(i));
    }
    const idx = selectCacheBreakpointIndexes(msgs);
    // info 28 条消息：尾部 = u(13) idx 26；stable-prefix = 倒数第二条非 assistant = u(12) idx 24
    expect(idx).toEqual([24, 26]);
  });

  it('assistant 消息不承载断点', () => {
    const msgs = [u(0), a(0)];
    const idx = selectCacheBreakpointIndexes(msgs);
    for (const i of idx) {
      expect(msgs[i].role).not.toBe('assistant');
    }
  });

  it('锚点与 stable-prefix/尾部去重（锚点即尾部时不重复挂）', () => {
    const msgs: CacheBreakpointMessage[] = [];
    for (let i = 0; i < 14; i += 1) {
      msgs.push(u(i), a(i));
    }
    msgs.push(u(14)); // info 第 15 个 user turn 且即尾部
    const idx = selectCacheBreakpointIndexes(msgs);
    expect(new Set(idx).size).toBe(idx.length);
  });

  it('空消息返回空数组', () => {
    expect(selectCacheBreakpointIndexes([])).toEqual([]);
  });

  it('仅一条非 assistant：挂它本身', () => {
    expect(selectCacheBreakpointIndexes([u(0)])).toEqual([0]);
  });

  it('decimationInterval 可覆盖', () => {
    const msgs: CacheBreakpointMessage[] = [];
    for (let i = 0; i < 3; i += 1) {
      msgs.push(u(i), a(i));
    }
    const idx = selectCacheBreakpointIndexes(msgs, { decimationInterval: 2 });
    // info 3 个 turn 达标 2 → 锚点 u(1) idx 2
    expect(idx).toContain(2);
  });

  it('CACHE_DECIMATION_INTERVAL 为 15（IDE 同值）', () => {
    expect(CACHE_DECIMATION_INTERVAL).toBe(15);
  });

  it('锚点独立于 stable-prefix：3 断点齐备（17 turn 后补分隔 user）', () => {
    // info 17 turn (u,a)×17 后补一条独立 user divider：非 assistant 倒数第二条 = u(16)
    const msgs: CacheBreakpointMessage[] = [];
    for (let i = 0; i < 17; i += 1) {
      msgs.push(u(i), a(i));
    }
    msgs.push({ role: 'user', content: 'divider' });
    const idx = selectCacheBreakpointIndexes(msgs);
    // info 锚点 = u(14) idx 28（第 15 个 turn）；stable-prefix = u(16) idx 32；尾部 = divider idx 34
    expect(idx).toEqual([28, 32, 34]);
  });

  it('messageBudget=2：保留锚点与尾部，丢弃最低优先级的 stable-prefix', () => {
    const msgs: CacheBreakpointMessage[] = [];
    for (let i = 0; i < 17; i += 1) {
      msgs.push(u(i), a(i));
    }
    msgs.push({ role: 'user', content: 'divider' });
    const idx = selectCacheBreakpointIndexes(msgs, { messageBudget: 2 });
    // info 优先级 尾(34) > 锚点(28) > stable-prefix(32)：取前二 → [28,34]
    expect(idx).toEqual([28, 34]);
  });

  it('messageBudget=2 且无锚点（短会话）：尾 + stable-prefix', () => {
    const msgs = [u(0), a(0), u(1), a(1), u(2)];
    const idx = selectCacheBreakpointIndexes(msgs, { messageBudget: 2 });
    expect(idx).toEqual([2, 4]);
  });
});

/** markLastToolCacheBreakpoint 工具头部断点 */
describe('markLastToolCacheBreakpoint', () => {
  it('仅最后一个工具挂 anthropic cacheControl，其余不动', () => {
    const tools: Record<string, unknown> = {
      bash: { description: 'b' },
      read: { description: 'r' },
      write: { description: 'w' },
    };
    const out = markLastToolCacheBreakpoint(tools, true);
    expect((out.bash as Record<string, unknown>).providerOptions).toBeUndefined();
    expect((out.read as Record<string, unknown>).providerOptions).toBeUndefined();
    expect(
      ((out.write as Record<string, unknown>).providerOptions as {
        anthropic?: { cacheControl?: unknown };
      })?.anthropic?.cacheControl,
    ).toEqual({ type: 'ephemeral' });
  });

  it('不改原 record（浅拷贝，最后工具对象亦克隆）', () => {
    const tools: Record<string, unknown> = { bash: { description: 'b' } };
    const out = markLastToolCacheBreakpoint(tools, true);
    expect(out).not.toBe(tools);
    expect((tools.bash as Record<string, unknown>).providerOptions).toBeUndefined();
  });

  it('保留既有 providerOptions 其余键与 anthropic 其余键', () => {
    const tools: Record<string, unknown> = {
      read: {
        providerOptions: { anthropic: { deferLoading: true }, other: 1 },
      },
    };
    const out = markLastToolCacheBreakpoint(tools, true);
    const po = (out.read as Record<string, unknown>).providerOptions as {
      anthropic?: Record<string, unknown>;
      other?: number;
    };
    expect(po.other).toBe(1);
    expect(po.anthropic?.deferLoading).toBe(true);
    expect(po.anthropic?.cacheControl).toEqual({ type: 'ephemeral' });
  });

  it('禁用或空集原样返回', () => {
    const tools: Record<string, unknown> = { bash: { description: 'b' } };
    expect(markLastToolCacheBreakpoint(tools, false)).toBe(tools);
    expect(markLastToolCacheBreakpoint({}, true)).toEqual({});
  });
});

/** applyAnthropicCacheBreakpoints 多断点注入 */
describe('applyAnthropicCacheBreakpoints 多断点', () => {
  it('达到锚点条件时断点集合正确（锚点与 stable-prefix 去重后 2 个）', () => {
    const msgs: CacheBreakpointMessage[] = [];
    for (let i = 0; i < 16; i += 1) {
      msgs.push(u(i), a(i));
    }
    const out = applyAnthropicCacheBreakpoints(msgs);
    const marked = out
      .map((m, i) => ({ i, cc: (m.providerOptions?.anthropic as Record<string, unknown> | undefined)?.cacheControl }))
      .filter((x) => !!x.cc)
      .map((x) => x.i);
    // info u 全部在偶数位：非 assistant 倒数第二条 = u(14) idx 28（与锚点重合去重）；尾部 = u(15) idx 30
    expect(marked).toEqual([28, 30]);
    for (const i of marked) {
      expect(out[i].role).not.toBe('assistant');
    }
  });

  it('既有 cacheControl 先剥离再重挂（不累积）', () => {
    const polluted: CacheBreakpointMessage = {
      role: 'user',
      content: 'x',
      providerOptions: { anthropic: { cacheControl: { type: 'ephemeral' }, other: 1 } },
    };
    const out = applyAnthropicCacheBreakpoints([polluted, u(1)]);
    const markedCount = out.filter(
      (m) => (m.providerOptions?.anthropic as Record<string, unknown> | undefined)?.cacheControl,
    ).length;
    // info 两条非 assistant：stable-prefix=polluted idx 0 + 尾部=u(1) idx 1，共 2 个断点
    expect(markedCount).toBe(2);
    // info 非 cacheControl 键保留（污染消息被重挂后 other 仍在）
    expect((out[0].providerOptions?.anthropic as Record<string, unknown> | undefined)?.other).toBe(1);
  });

  it('滚动重算：随消息增长尾断点前移到当前末条（逐 step 护缓存）', () => {
    // info 模拟 agent loop 逐步追加 assistant/tool：每 step 对当前消息重算断点，
    // info 尾断点必须落在当前末条非 assistant，上一步产出才能被下一步命中
    const step2: CacheBreakpointMessage[] = [
      u(0),
      a(0),
      u(1),
      a(1),
      u(2),
      { role: 'tool', content: 't2' },
    ];
    const out = applyAnthropicCacheBreakpoints(step2);
    const marked = out
      .map((m, i) => ({ i, cc: (m.providerOptions?.anthropic as Record<string, unknown> | undefined)?.cacheControl }))
      .filter((x) => !!x.cc)
      .map((x) => x.i);
    // info 末条 tool idx 5 成为尾断点（旧轮首尾 u(1) 已非末位）
    expect(marked[marked.length - 1]).toBe(5);
  });
});
