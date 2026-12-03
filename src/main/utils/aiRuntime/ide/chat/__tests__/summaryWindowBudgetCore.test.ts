/**
 * summaryWindowBudgetCore 测试 — 摘要输出/输入预算、最小输入预算、溢出减半、
 * 分窗装箱（快路径 / 单条超大 / 分隔符膨胀回退 / 跨窗缓存）
 */
import {
  clampSummaryTextToTokenBudget,
  DEFAULT_SUMMARY_INPUT_WINDOW_TOKENS,
  DEFAULT_SUMMARY_RESERVE_TOKENS,
  MAX_SUMMARY_TOKENS,
  MIN_SUMMARY_INPUT_TOKENS,
  packSummaryWindow,
  resolveMinSummaryInputBudget,
  resolveOverflowInputBudget,
  resolveSummaryInputBudget,
  resolveSummaryOutputBudget,
  resolveSummaryReserveTokens,
} from '../summaryWindowBudgetCore';

describe('resolveSummaryReserveTokens — 摘要有效预留', () => {
  it('200K 窗口按有效窗口 15% 推导（maxOutput 参与有效窗口折算）', () => {
    expect(
      resolveSummaryReserveTokens({ contextWindowTokens: 200_000, maxOutputTokens: 16_384 }),
    ).toBe(27_542);
    expect(
      resolveSummaryReserveTokens({ contextWindowTokens: 200_000, maxOutputTokens: 4_000 }),
    ).toBe(29_400);
  });

  it('1M 窗口按有效窗口 15% 推导且不额外封顶', () => {
    expect(
      resolveSummaryReserveTokens({ contextWindowTokens: 1_000_000, maxOutputTokens: 16_384 }),
    ).toBe(147_542);
  });

  it('configuredReserve 取与比例预留的较大值', () => {
    expect(
      resolveSummaryReserveTokens({
        contextWindowTokens: 200_000,
        maxOutputTokens: 16_384,
        configuredReserveTokens: 40_000,
      }),
    ).toBe(40_000);
    expect(
      resolveSummaryReserveTokens({
        contextWindowTokens: 200_000,
        maxOutputTokens: 16_384,
        configuredReserveTokens: 10_000,
      }),
    ).toBe(27_542);
  });

  it('窗口未知时按默认 200K 推导', () => {
    expect(resolveSummaryReserveTokens({ contextWindowTokens: 0, maxOutputTokens: 16_384 })).toBe(
      27_542,
    );
  });

  it('200K/1M 窗口配合比例预留后输出预算封顶 16384', () => {
    const reserve200k = resolveSummaryReserveTokens({
      contextWindowTokens: 200_000,
      maxOutputTokens: 16_384,
    });
    const reserve1m = resolveSummaryReserveTokens({
      contextWindowTokens: 1_000_000,
      maxOutputTokens: 16_384,
    });
    expect(
      resolveSummaryOutputBudget({ contextWindowTokens: 200_000, reserveTokens: reserve200k })
        .maxTokens,
    ).toBe(MAX_SUMMARY_TOKENS);
    expect(
      resolveSummaryOutputBudget({ contextWindowTokens: 1_000_000, reserveTokens: reserve1m })
        .maxTokens,
    ).toBe(MAX_SUMMARY_TOKENS);
  });
});

describe('resolveSummaryOutputBudget — 摘要输出预算', () => {
  it('未配置时按 reserve 的 0.8 且受 MAX 上限约束', () => {
    const result = resolveSummaryOutputBudget({ contextWindowTokens: 200_000, reserveTokens: 16_384 });
    expect(result.maxTokens).toBe(13_107);
    expect(result.source).toBe('default');
  });

  it('reserve 很大时默认输出封顶 MAX_SUMMARY_TOKENS', () => {
    const result = resolveSummaryOutputBudget({ contextWindowTokens: 200_000, reserveTokens: 30_000 });
    expect(result.maxTokens).toBe(MAX_SUMMARY_TOKENS);
    expect(result.maxTokens).toBe(16_384);
  });

  it('显式配置受模型输出上限钳制', () => {
    const result = resolveSummaryOutputBudget({
      contextWindowTokens: 200_000,
      reserveTokens: 16_384,
      configuredSummaryMaxTokens: 32_768,
      modelMaxOutputTokens: 20_000,
    });
    expect(result.maxTokens).toBe(20_000);
    expect(result.source).toBe('configured');
  });

  it('显式配置正常生效并标记来源', () => {
    const result = resolveSummaryOutputBudget({
      contextWindowTokens: 200_000,
      reserveTokens: 16_384,
      configuredSummaryMaxTokens: 8_192,
    });
    expect(result.maxTokens).toBe(8_192);
    expect(result.source).toBe('configured');
  });

  it('非法配置（0 / NaN / 负数 / 无穷）回落默认值', () => {
    for (const configured of [0, Number.NaN, -1, Number.POSITIVE_INFINITY]) {
      const result = resolveSummaryOutputBudget({
        contextWindowTokens: 200_000,
        reserveTokens: 16_384,
        configuredSummaryMaxTokens: configured,
      });
      expect(result.maxTokens).toBe(13_107);
      expect(result.source).toBe('default');
    }
  });

  it('reserve 非正或缺失时按缺省 16384 推导 13107，不退化为 1 token', () => {
    expect(DEFAULT_SUMMARY_RESERVE_TOKENS).toBe(16_384);
    for (const reserveTokens of [0, -1, Number.NaN, Number.NEGATIVE_INFINITY]) {
      const result = resolveSummaryOutputBudget({
        contextWindowTokens: 200_000,
        reserveTokens,
      });
      expect(result.maxTokens).toBe(13_107);
      expect(result.source).toBe('default');
    }
  });

  it('configured=0 走自动公式，并随有效预留推导（200K → 16384）', () => {
    const reserveTokens = resolveSummaryReserveTokens({
      contextWindowTokens: 200_000,
      maxOutputTokens: 16_384,
    });
    const result = resolveSummaryOutputBudget({
      contextWindowTokens: 200_000,
      reserveTokens,
      configuredSummaryMaxTokens: 0,
    });
    expect(result.source).toBe('default');
    expect(result.maxTokens).toBe(MAX_SUMMARY_TOKENS);
  });
});

describe('resolveSummaryInputBudget — 摘要输入总预算', () => {
  it('按窗口 0.8 减去输出预算', () => {
    expect(resolveSummaryInputBudget(200_000, 16_384)).toBe(143_616);
  });

  it('窗口未知（0）按默认窗口兜底', () => {
    expect(resolveSummaryInputBudget(0, 16_384)).toBe(143_616);
    expect(DEFAULT_SUMMARY_INPUT_WINDOW_TOKENS).toBe(200_000);
  });

  it('输出预算挤压到 0.8 窗口时输入预算下限为 1', () => {
    expect(resolveSummaryInputBudget(200_000, 160_000)).toBe(1);
    expect(resolveSummaryInputBudget(200_000, 1_000_000)).toBe(1);
  });

  it('窗口为负时同样按默认窗口兜底', () => {
    expect(resolveSummaryInputBudget(-5, 16_384)).toBe(143_616);
  });
});

describe('resolveMinSummaryInputBudget — 溢出重试最小窗口', () => {
  it('大窗口取 MIN_SUMMARY_INPUT_TOKENS 上限', () => {
    expect(resolveMinSummaryInputBudget(200_000)).toBe(MIN_SUMMARY_INPUT_TOKENS);
    expect(MIN_SUMMARY_INPUT_TOKENS).toBe(16_384);
  });

  it('小窗口按窗口 1/8 缩放但保留 1024 下限', () => {
    expect(resolveMinSummaryInputBudget(40_000)).toBe(5_000);
    expect(resolveMinSummaryInputBudget(4_000)).toBe(1_024);
  });

  it('窗口未知按默认窗口计算', () => {
    expect(resolveMinSummaryInputBudget(0)).toBe(MIN_SUMMARY_INPUT_TOKENS);
  });
});

describe('resolveOverflowInputBudget — 溢出减半', () => {
  it('携带摘要 + max(最小窗口, 已发送一半) 作为新输入预算', () => {
    expect(
      resolveOverflowInputBudget({ carriedTokens: 1_000, sentTokens: 100_000, minInputTokens: 16_384 }),
    ).toBe(51_000);
  });

  it('已发送不足最小窗口时取最小窗口', () => {
    expect(
      resolveOverflowInputBudget({ carriedTokens: 0, sentTokens: 1_000, minInputTokens: 16_384 }),
    ).toBe(16_384);
  });

  it('负数入参按 0 处理', () => {
    expect(
      resolveOverflowInputBudget({ carriedTokens: -10, sentTokens: -20, minInputTokens: -1 }),
    ).toBe(0);
  });
});

describe('packSummaryWindow — 分窗装箱', () => {
  /** 序列化为换行拼接（用于制造分隔符膨胀） */
  const serialize = (items: readonly string[]): string => items.join('\n');

  it('单窗快路径：整段 fit 时只计量一次且覆盖全部', () => {
    const items = ['aa', 'bb'];
    const countTokens = jest.fn((text: string): number => text.length);
    const window = packSummaryWindow({
      items,
      start: 0,
      budgetTokens: 100,
      serialize,
      countTokens,
      fastPath: true,
    });
    expect(window.fits).toBe(true);
    expect(window.end).toBe(items.length);
    expect(window.items).toEqual(items);
    expect(countTokens).toHaveBeenCalledTimes(1);
  });

  it('单条超大消息不丢条并标记 not fits，交由上层截断', () => {
    const items = ['aaaaaaaaaa'];
    const countTokens = jest.fn((text: string): number => text.length);
    const window = packSummaryWindow({
      items,
      start: 0,
      budgetTokens: 5,
      serialize,
      countTokens,
      fastPath: false,
    });
    expect(window.fits).toBe(false);
    expect(window.end).toBe(1);
    expect(window.items).toEqual(['aaaaaaaaaa']);
    expect(window.tokens).toBe(10);
  });

  it('分隔符膨胀时回退到真正 fit 的消息边界', () => {
    const items = ['aaaaaaaaaa', 'bbbbbbbbbb'];
    const countTokens = jest.fn((text: string): number => text.length);
    const window = packSummaryWindow({
      items,
      start: 0,
      budgetTokens: 20,
      serialize,
      countTokens,
      fastPath: false,
    });
    expect(window.fits).toBe(true);
    expect(window.end).toBe(1);
    expect(window.items).toEqual(['aaaaaaaaaa']);
  });

  it('多窗切分在消息边界连续且不重叠', () => {
    const items = ['aaaa', 'bbbb', 'cccc', 'dddd'];
    const countTokens = jest.fn((text: string): number => text.length);
    const first = packSummaryWindow({
      items,
      start: 0,
      budgetTokens: 9,
      serialize,
      countTokens,
      fastPath: false,
    });
    expect(first.start).toBe(0);
    expect(first.end).toBe(2);
    const second = packSummaryWindow({
      items,
      start: first.end,
      budgetTokens: 9,
      serialize,
      countTokens,
      itemTokens: first.itemTokens,
      fastPath: false,
    });
    expect(second.start).toBe(first.end);
    expect(second.end).toBe(items.length);
    expect(second.items).toEqual(['cccc', 'dddd']);
  });

  it('itemTokens 缓存跨窗复用：第二次不重复逐条计量', () => {
    const items = ['aaaa', 'bbbb', 'cccc', 'dddd'];
    const firstCounter = jest.fn((text: string): number => text.length);
    const first = packSummaryWindow({
      items,
      start: 0,
      budgetTokens: 9,
      serialize,
      countTokens: firstCounter,
      fastPath: false,
    });
    const secondCounter = jest.fn((text: string): number => text.length);
    packSummaryWindow({
      items,
      start: first.end,
      budgetTokens: 9,
      serialize,
      countTokens: secondCounter,
      itemTokens: first.itemTokens,
      fastPath: false,
    });
    expect(secondCounter).toHaveBeenCalledTimes(1);
  });

  it('空列表返回空窗口', () => {
    const window = packSummaryWindow({
      items: [] as string[],
      start: 0,
      budgetTokens: 10,
      serialize,
      countTokens: (text: string): number => text.length,
      fastPath: true,
    });
    expect(window.fits).toBe(true);
    expect(window.end).toBe(0);
    expect(window.items).toEqual([]);
  });
});

describe('clampSummaryTextToTokenBudget — 超大单条截断', () => {
  const countTokens = (text: string): number => text.length;

  it('未超预算时原样返回', () => {
    expect(
      clampSummaryTextToTokenBudget({ text: 'short', budgetTokens: 10, countTokens }),
    ).toBe('short');
  });

  it('超预算时截断到预算内并附省略提示', () => {
    const text = 'x'.repeat(100);
    const clamped = clampSummaryTextToTokenBudget({
      text,
      budgetTokens: 20,
      countTokens,
    });
    expect(clamped.length).toBeLessThanOrEqual(20);
    expect(clamped).toContain('超长部分已省略');
  });

  it('预算过小放不下提示时退化为纯前缀', () => {
    const clamped = clampSummaryTextToTokenBudget({
      text: 'x'.repeat(100),
      budgetTokens: 5,
      countTokens,
    });
    expect(clamped.length).toBeLessThanOrEqual(5);
    expect(clamped).toBe('xxxxx');
  });

  it('截断不切代理对', () => {
    const text = `${'a'.repeat(4)}😀${'b'.repeat(20)}`;
    const clamped = clampSummaryTextToTokenBudget({
      text,
      budgetTokens: 6,
      countTokens,
      marker: '',
    });
    expect(clamped.length).toBeLessThanOrEqual(6);
    expect(clamped.includes('\uFFFD')).toBe(false);
    // info 截断落在完整代理对之后，保留完整 emoji
    expect(clamped).toBe('aaaa\u{1F600}');
  });

  it('截断落在代理对中间时回退一位', () => {
    const text = `${'a'.repeat(4)}\u{1F600}${'b'.repeat(20)}`;
    const clamped = clampSummaryTextToTokenBudget({
      text,
      budgetTokens: 5,
      countTokens,
      marker: '',
    });
    expect(clamped).toBe('aaaa');
  });

  it('非正预算返回空串', () => {
    expect(
      clampSummaryTextToTokenBudget({ text: 'abc', budgetTokens: 0, countTokens }),
    ).toBe('');
  });
});
