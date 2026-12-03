/**
 * summaryFoldCore 测试 — 全量折叠、上一窗摘要携带、调用方初值、溢出减半、非溢出上抛、
 * 取消级联与单条超大截断
 */
import { CompactionAbortError } from '../compactionAbortCore';
import { foldSummaryWindows } from '../summaryFoldCore';

/** 构造带稳定前缀的大历史条目 */
function makeItems(count: number): string[] {
  return Array.from({ length: count }, (_value, index) => `turn${index}-${'x'.repeat(60)}`);
}

describe('foldSummaryWindows', () => {
  it('小历史单窗一次摘要覆盖全部消息', async () => {
    const items = ['alpha', 'beta'];
    const prompts: string[] = [];

    const result = await foldSummaryWindows({
      items,
      contextWindowTokens: 200_000,
      reserveTokens: 16_384,
      serialize: (list) => list.join('\n'),
      countTokens: (text) => text.length,
      summarize: async ({ windowText, maxOutputTokens }) => {
        prompts.push(windowText);
        expect(maxOutputTokens).toBe(13_107);
        return 'SINGLE';
      },
    });

    expect(prompts).toHaveLength(1);
    expect(prompts[0]).toContain('alpha');
    expect(prompts[0]).toContain('beta');
    expect(result.windowCount).toBe(1);
    expect(result.summary).toBe('SINGLE');
  });

  it('configured=0 视为自动，按缺省 reserve 推导输出预算', async () => {
    let observed = 0;

    await foldSummaryWindows({
      items: ['a'],
      contextWindowTokens: 200_000,
      reserveTokens: 16_384,
      configuredSummaryMaxTokens: 0,
      serialize: (list) => list.join('\n'),
      countTokens: (text) => text.length,
      summarize: async ({ maxOutputTokens }) => {
        observed = maxOutputTokens;
        return 'S';
      },
    });

    expect(observed).toBe(13_107);
  });

  it('大历史分多窗全量折叠，首窗含最早轮、末窗含最晚轮', async () => {
    const items = makeItems(12);
    const prompts: string[] = [];
    const summaries: string[] = [];

    const result = await foldSummaryWindows({
      items,
      contextWindowTokens: 1_000,
      reserveTokens: 200,
      configuredSummaryMaxTokens: 100,
      serialize: (list) => list.join('\n'),
      countTokens: (text) => text.length,
      summarize: async ({ windowText, windowIndex }) => {
        prompts.push(windowText);
        const summary = `summary-${windowIndex}`;
        summaries.push(summary);
        return summary;
      },
    });

    expect(result.windowCount).toBeGreaterThan(1);
    expect(prompts[0]).toContain('turn0');
    expect(prompts[prompts.length - 1]).toContain('turn11');
    expect(result.summary).toBe(summaries[summaries.length - 1]);
  });

  it('每窗按上一窗真实摘要装填并把 carried 传入请求', async () => {
    const items = makeItems(12);
    const carriedSeen: string[] = [];

    const result = await foldSummaryWindows({
      items,
      contextWindowTokens: 1_000,
      reserveTokens: 200,
      configuredSummaryMaxTokens: 100,
      serialize: (list) => list.join('\n'),
      countTokens: (text) => text.length,
      summarize: async ({ carriedSummary, windowIndex }) => {
        carriedSeen.push(carriedSummary);
        return `S${windowIndex}`;
      },
    });

    expect(carriedSeen[0]).toBe('');
    expect(carriedSeen[1]).toBe('S0');
    expect(result.summary).toBe(`S${result.windowCount - 1}`);
  });

  it('调用方初值作为首个 carried 并计入预算', async () => {
    const items = makeItems(6);
    const carriedSeen: string[] = [];

    const result = await foldSummaryWindows({
      items,
      initialSummary: 'PREVIOUS',
      contextWindowTokens: 1_000,
      reserveTokens: 200,
      configuredSummaryMaxTokens: 100,
      serialize: (list) => list.join('\n'),
      countTokens: (text) => text.length,
      summarize: async ({ carriedSummary, windowIndex }) => {
        carriedSeen.push(carriedSummary);
        return `N${windowIndex}`;
      },
    });

    expect(carriedSeen[0]).toBe('PREVIOUS');
    expect(result.summary).toBe(`N${result.windowCount - 1}`);
  });

  it('溢出时按已发送一半缩小窗口并最终覆盖全部', async () => {
    const items = Array.from(
      { length: 60 },
      (_value, index) => `item${index}-${'y'.repeat(1_000)}`,
    );
    let rejected = 0;

    const result = await foldSummaryWindows({
      items,
      contextWindowTokens: 40_000,
      reserveTokens: 200,
      configuredSummaryMaxTokens: 100,
      serialize: (list) => list.join('\n'),
      countTokens: (text) => text.length,
      summarize: async ({ windowText, windowIndex }) => {
        if (windowText.length > 20_000) {
          rejected += 1;
          throw new Error('prompt is too long: context_length_exceeded');
        }
        return `S${windowIndex}`;
      },
    });

    expect(rejected).toBeGreaterThan(0);
    expect(rejected).toBeLessThan(4);
    expect(result.overflowRetries).toBeGreaterThan(0);
    expect(result.windowCount).toBeGreaterThan(0);
    expect(result.summary).toBe(`S${result.windowCount - 1}`);
  });

  it('非溢出失败原样上抛且只发起一次请求', async () => {
    const items = makeItems(12);
    const failure = new Error('provider exploded');
    let calls = 0;

    await expect(
      foldSummaryWindows({
        items,
        contextWindowTokens: 1_000,
        reserveTokens: 200,
        configuredSummaryMaxTokens: 100,
        serialize: (list) => list.join('\n'),
        countTokens: (text) => text.length,
        summarize: async () => {
          calls += 1;
          throw failure;
        },
      }),
    ).rejects.toBe(failure);
    expect(calls).toBe(1);
  });

  it('首窗后取消则不再发起下一窗请求', async () => {
    const items = makeItems(12);
    const controller = new AbortController();
    let calls = 0;

    await expect(
      foldSummaryWindows({
        items,
        contextWindowTokens: 1_000,
        reserveTokens: 200,
        configuredSummaryMaxTokens: 100,
        serialize: (list) => list.join('\n'),
        countTokens: (text) => text.length,
        signal: controller.signal,
        summarize: async () => {
          calls += 1;
          controller.abort(new CompactionAbortError());
          return 'S';
        },
      }),
    ).rejects.toBeInstanceOf(CompactionAbortError);
    expect(calls).toBe(1);
  });

  it('单条超大消息交由上层截断后再请求摘要', async () => {
    const items = ['z'.repeat(5_000)];
    let captured = '';

    const result = await foldSummaryWindows({
      items,
      contextWindowTokens: 1_000,
      reserveTokens: 200,
      configuredSummaryMaxTokens: 100,
      serialize: (list) => list.join('\n'),
      countTokens: (text) => text.length,
      clampOversized: ({ text, budgetTokens }) => text.slice(0, budgetTokens),
      summarize: async ({ windowText }) => {
        captured = windowText;
        return 'S';
      },
    });

    expect(captured.length).toBe(700);
    expect(result.windowCount).toBe(1);
  });
});
