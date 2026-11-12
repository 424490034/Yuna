import {
  SUB_AGENT_HISTORY_CHAR_CAP,
  SUB_AGENT_TOOL_RESULT_CHAR_CAP,
  SUB_AGENT_TOOL_RESULT_PLACEHOLDER,
  capSubAgentHistory,
  truncateToolResultPayload,
  truncateToolResultText,
  wrapToolSetResultBudget,
} from '../subAgentContextCore';

describe('truncateToolResultText', () => {
  it('未超预算时原样返回', () => {
    const text = 'a'.repeat(SUB_AGENT_TOOL_RESULT_CHAR_CAP);
    expect(truncateToolResultText(text)).toBe(text);
  });

  it('超预算时头尾保留且中段带省略标注', () => {
    const text = `${'H'.repeat(15_000)}${'M'.repeat(30_000)}${'T'.repeat(10_000)}`;
    const out = truncateToolResultText(text);
    expect(out.length).toBeLessThan(text.length);
    expect(out.startsWith('H'.repeat(100))).toBe(true);
    expect(out.endsWith('T'.repeat(100))).toBe(true);
    expect(out).toContain('已省略中段');
    expect(out).not.toContain('M'.repeat(1000));
  });

  it('省略后总长不超过预算余量（标注自身开销有限）', () => {
    const text = 'x'.repeat(SUB_AGENT_TOOL_RESULT_CHAR_CAP * 10);
    const out = truncateToolResultText(text);
    // 头 60% + 尾 25% + 标注，总长应显著小于 2 倍预算
    expect(out.length).toBeLessThan(SUB_AGENT_TOOL_RESULT_CHAR_CAP * 2);
  });
});

describe('truncateToolResultPayload', () => {
  it('字符串载荷直截', () => {
    const out = truncateToolResultPayload('y'.repeat(50_000), 1000);
    expect(typeof out).toBe('string');
    expect((out as string).length).toBeLessThan(2000);
  });

  it('text 形状载荷截 value 并保留其余字段', () => {
    const out = truncateToolResultPayload(
      { type: 'text', value: 'z'.repeat(50_000), extra: 1 },
      1000,
    ) as { type: string; value: string; extra: number };
    expect(out.type).toBe('text');
    expect(out.extra).toBe(1);
    expect(out.value.length).toBeLessThan(2000);
  });

  it('对象/数组/短字符串原样透传', () => {
    const obj = { type: 'content', media: ['a'] };
    expect(truncateToolResultPayload(obj)).toBe(obj);
    expect(truncateToolResultPayload('short')).toBe('short');
    expect(truncateToolResultPayload(null)).toBeNull();
  });
});

describe('wrapToolSetResultBudget', () => {
  it('包装 execute 输出并透传入参', async () => {
    const calls: unknown[] = [];
    const toolSet: Record<string, unknown> = {
      read_file: {
        execute: async (input: unknown) => {
          calls.push(input);
          return 'r'.repeat(50_000);
        },
      },
      no_exec: { description: 'no execute' },
    };
    wrapToolSetResultBudget(toolSet, 1000);
    const tool = toolSet.read_file as {
      execute: (input: unknown, options?: unknown) => Promise<unknown>;
    };
    const out = (await tool.execute({ path: 'a.ts' }, { abortSignal: null })) as string;
    expect(calls).toEqual([{ path: 'a.ts' }]);
    expect(out.length).toBeLessThan(2000);
    expect(toolSet.no_exec).toBeDefined();
  });

  it('包装后非字符串结构化输出原样透传', async () => {
    const structured = { type: 'content', ok: true };
    const toolSet: Record<string, unknown> = {
      tool: {
        execute: async () => structured,
      },
    };
    wrapToolSetResultBudget(toolSet, 1000);
    const tool = toolSet.tool as { execute: () => Promise<unknown> };
    await expect(tool.execute()).resolves.toBe(structured);
  });
});

describe('capSubAgentHistory', () => {
  it('未超预算时等值返回', () => {
    const msgs = [
      { role: 'assistant' as const, content: 'a'.repeat(100) },
      { role: 'user' as const, content: 'b'.repeat(100) },
    ];
    expect(capSubAgentHistory(msgs)).toEqual(msgs);
  });

  it('超预算时从最旧丢弃并保留最新条目', () => {
    const cap = 1200;
    const msgs = [
      { role: 'assistant' as const, content: 'A'.repeat(800) },
      { role: 'user' as const, content: 'B'.repeat(800) },
      { role: 'assistant' as const, content: 'C'.repeat(300) },
    ];
    const out = capSubAgentHistory(msgs, cap);
    // A 超预算被丢；B+C=1100 ≤ 1200 保留
    expect(out).toHaveLength(2);
    expect(out[0].content).toBe('B'.repeat(800));
    expect(out[1].content).toBe('C'.repeat(300));
    expect(
      out.reduce((s, m) => s + m.content.length, 0),
    ).toBeLessThanOrEqual(cap);
  });

  it('单条超预算保底保留并截断', () => {
    const msgs = [{ role: 'assistant' as const, content: 'D'.repeat(5000) }];
    const out = capSubAgentHistory(msgs, 1000);
    expect(out).toHaveLength(1);
    expect(out[0].content.length).toBeLessThan(2000);
    expect(out[0].content).toContain('已省略中段');
  });

  it('超预算优先置空旧工具结果（保留消息与配对，前缀稳定）', () => {
    const cap = 1200;
    const placeholder = SUB_AGENT_TOOL_RESULT_PLACEHOLDER;
    const msgs = [
      {
        role: 'tool' as const,
        content: [
          {
            type: 'tool-result',
            toolCallId: 'c1',
            toolName: 'read',
            output: { type: 'text', value: 'R'.repeat(2000) },
          },
        ],
      },
      { role: 'assistant' as const, content: 'done' },
    ];
    const out = capSubAgentHistory(msgs, cap);
    // info 消息条数不变，工具结果被置空且保留 toolCallId
    expect(out).toHaveLength(2);
    const blocks = out[0].content as Array<Record<string, unknown>>;
    expect(blocks[0].toolCallId).toBe('c1');
    expect((blocks[0].output as { value: string }).value).toBe(placeholder);
  });

  it('空历史返回空数组', () => {
    expect(capSubAgentHistory([])).toEqual([]);
  });

  it('默认预算导出值合理', () => {
    expect(SUB_AGENT_HISTORY_CHAR_CAP).toBeGreaterThan(0);
    expect(SUB_AGENT_TOOL_RESULT_CHAR_CAP).toBeGreaterThan(0);
  });
});
