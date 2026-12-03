/**
 * 模型定价目录内核单测（解析 / 校验 / 分档 / 目录口径成本）
 *
 * @jest-environment node
 */

import {
  buildPricingCatalog,
  computeCatalogCost,
  parsePricingCard,
  parsePricingCatalogEntry,
  resolveEffectivePricingCard,
  selectDiscoveredPricingForInput,
} from '../pricingCatalogCore';

describe('parsePricingCard', () => {
  it('合法单价卡解析通过（含可选缓存腿）', () => {
    const card = parsePricingCard({
      inputPerMillion: 0.6,
      outputPerMillion: 2.2,
      cacheReadPerMillion: 0.11,
      cacheWritePerMillion: 3,
    });
    expect(card).toEqual({
      inputPerMillion: 0.6,
      outputPerMillion: 2.2,
      cacheReadPerMillion: 0.11,
      cacheWritePerMillion: 3,
    });
  });

  it('可选缓存腿缺省时字段不出现', () => {
    const card = parsePricingCard({ inputPerMillion: 1, outputPerMillion: 3 });
    expect(card).toEqual({ inputPerMillion: 1, outputPerMillion: 3 });
    expect(card?.cacheReadPerMillion).toBeUndefined();
    expect(card?.cacheWritePerMillion).toBeUndefined();
  });

  it('缺失必填腿或非法数值返回 null', () => {
    expect(parsePricingCard({ outputPerMillion: 2 })).toBeNull();
    expect(parsePricingCard({ inputPerMillion: -1, outputPerMillion: 2 })).toBeNull();
    expect(parsePricingCard({ inputPerMillion: 1, outputPerMillion: Number.POSITIVE_INFINITY })).toBeNull();
    expect(parsePricingCard({ inputPerMillion: 1, outputPerMillion: 2, cacheReadPerMillion: 'x' })).toBeNull();
    expect(parsePricingCard(null)).toBeNull();
    expect(parsePricingCard('card')).toBeNull();
  });
});

describe('parsePricingCatalogEntry', () => {
  it('合法条目解析通过（含长上下文分档）', () => {
    const entry = parsePricingCatalogEntry({
      modelId: 'glm-4.7',
      card: { inputPerMillion: 0.6, outputPerMillion: 2.2, cacheReadPerMillion: 0.11 },
      longContext: {
        inputThresholdTokens: 128_000,
        inputPerMillion: 1.2,
        outputPerMillion: 4.4,
        inputThresholdInclusive: true,
      },
    });
    expect(entry?.modelId).toBe('glm-4.7');
    expect(entry?.card.inputPerMillion).toBe(0.6);
    expect(entry?.longContext?.inputThresholdTokens).toBe(128_000);
    expect(entry?.longContext?.inputThresholdInclusive).toBe(true);
  });

  it('模型 id 非法或单价卡缺失返回 null', () => {
    expect(parsePricingCatalogEntry({ card: { inputPerMillion: 1, outputPerMillion: 2 } })).toBeNull();
    expect(parsePricingCatalogEntry({ modelId: '  ', card: { inputPerMillion: 1, outputPerMillion: 2 } })).toBeNull();
    expect(parsePricingCatalogEntry({ modelId: 'm1', card: null })).toBeNull();
    expect(parsePricingCatalogEntry('entry')).toBeNull();
  });

  it('长上下文分档阈值非法时整条拒绝', () => {
    expect(
      parsePricingCatalogEntry({
        modelId: 'm1',
        card: { inputPerMillion: 1, outputPerMillion: 2 },
        longContext: { inputThresholdTokens: 0, inputPerMillion: 2, outputPerMillion: 4 },
      }),
    ).toBeNull();
    expect(
      parsePricingCatalogEntry({
        modelId: 'm1',
        card: { inputPerMillion: 1, outputPerMillion: 2 },
        longContext: { inputPerMillion: 2, outputPerMillion: 4 },
      }),
    ).toBeNull();
    expect(
      parsePricingCatalogEntry({
        modelId: 'm1',
        card: { inputPerMillion: 1, outputPerMillion: 2 },
        longContext: { inputThresholdTokens: 1000, inputPerMillion: -2, outputPerMillion: 4 },
      }),
    ).toBeNull();
  });
});

describe('buildPricingCatalog', () => {
  it('非法条目告警跳过且不影响合法条目', () => {
    const invalid: string[] = [];
    const catalog = buildPricingCatalog({
      source: [
        { modelId: 'm-ok', card: { inputPerMillion: 1, outputPerMillion: 2 } },
        { modelId: 'm-bad', card: { inputPerMillion: -1, outputPerMillion: 2 } },
        { card: { inputPerMillion: 1, outputPerMillion: 2 } },
        'junk',
      ],
      onInvalid: (modelId) => invalid.push(modelId),
    });
    expect(catalog.size).toBe(1);
    expect(catalog.get('m-ok')?.card.outputPerMillion).toBe(2);
    expect(invalid).toEqual(['m-bad', '(unnamed)', '(unnamed)']);
  });
});

describe('resolveEffectivePricingCard', () => {
  const base = { inputPerMillion: 0.6, outputPerMillion: 2.2 };
  const tier = {
    inputThresholdTokens: 100_000,
    inputPerMillion: 1.2,
    outputPerMillion: 4.4,
  };

  it('未达阈值时用基础卡', () => {
    const card = resolveEffectivePricingCard({ modelId: 'm1', card: base, longContext: tier }, 99_999);
    expect(card.inputPerMillion).toBe(0.6);
  });

  it('超过阈值切换长上下文卡', () => {
    const card = resolveEffectivePricingCard({ modelId: 'm1', card: base, longContext: tier }, 100_001);
    expect(card.inputPerMillion).toBe(1.2);
    expect(card.outputPerMillion).toBe(4.4);
  });

  it('含边界标记时阈值处切换', () => {
    const inclusive = resolveEffectivePricingCard(
      { modelId: 'm1', card: base, longContext: { ...tier, inputThresholdInclusive: true } },
      100_000,
    );
    expect(inclusive.inputPerMillion).toBe(1.2);
    const exclusive = resolveEffectivePricingCard(
      { modelId: 'm1', card: base, longContext: { ...tier, inputThresholdInclusive: false } },
      100_000,
    );
    expect(exclusive.inputPerMillion).toBe(0.6);
  });

  it('无分档时恒为基础卡', () => {
    const card = resolveEffectivePricingCard({ modelId: 'm1', card: base }, 10_000_000);
    expect(card).toEqual(base);
  });
});

describe('computeCatalogCost', () => {
  it('输入扣除缓存读/写后分腿计价（去重不双计）', () => {
    const cost = computeCatalogCost(
      {
        modelId: 'm1',
        inputTokens: 1_000_000,
        outputTokens: 100_000,
        cacheReadTokens: 400_000,
        cacheWriteTokens: 100_000,
      },
      {
        inputPerMillion: 1,
        outputPerMillion: 2,
        cacheReadPerMillion: 0.1,
        cacheWritePerMillion: 3,
      },
    );
    // 非缓存输入 0.5M×1 + 输出 0.1M×2 + 缓存读 0.4M×0.1 + 缓存写 0.1M×3
    expect(cost).toBeCloseTo(0.5 + 0.2 + 0.04 + 0.3);
  });

  it('缓存读腿缺省按输入率计价', () => {
    const cost = computeCatalogCost(
      { modelId: 'm1', inputTokens: 1_000_000, outputTokens: 0, cacheReadTokens: 500_000 },
      { inputPerMillion: 1, outputPerMillion: 2 },
    );
    expect(cost).toBeCloseTo(0.5 * 1 + 0.5 * 1);
  });

  it('缓存写腿缺省按输入率计价（隐式缓存口径）', () => {
    const cost = computeCatalogCost(
      { modelId: 'm1', inputTokens: 800_000, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 200_000 },
      { inputPerMillion: 1, outputPerMillion: 2 },
    );
    expect(cost).toBeCloseTo(0.6 * 1 + 0.2 * 1);
  });

  it('负向 token 一律按 0 计（防御）', () => {
    const cost = computeCatalogCost(
      { modelId: 'm1', inputTokens: 1_000_000, outputTokens: 0, cacheReadTokens: -5, cacheWriteTokens: -5 },
      { inputPerMillion: 1, outputPerMillion: 2 },
    );
    expect(cost).toBeCloseTo(1);
  });
});

describe('selectDiscoveredPricingForInput', () => {
  const base = {
    inputPerMillion: 1,
    outputPerMillion: 2,
    cacheReadPerMillion: 0.1,
  };
  const longContext = {
    inputThreshold: 100_000,
    inputPerMillion: 3,
    outputPerMillion: 6,
  };

  it('未达阈值沿用基础发现单价', () => {
    expect(
      selectDiscoveredPricingForInput({ discovered: base, longContext, inputTokens: 99_999 }),
    ).toBe(base);
  });

  it('超过阈值切换长上下文卡并沿用缺失缓存腿', () => {
    expect(
      selectDiscoveredPricingForInput({ discovered: base, longContext, inputTokens: 100_001 }),
    ).toEqual({
      inputPerMillion: 3,
      outputPerMillion: 6,
      cacheReadPerMillion: 0.1,
    });
  });

  it('含边界标记时阈值处切换', () => {
    expect(
      selectDiscoveredPricingForInput({
        discovered: base,
        longContext: { ...longContext, inputThresholdInclusive: true },
        inputTokens: 100_000,
      }),
    ).toMatchObject({ inputPerMillion: 3 });
    expect(
      selectDiscoveredPricingForInput({
        discovered: base,
        longContext: { ...longContext, inputThresholdInclusive: false },
        inputTokens: 100_000,
      }),
    ).toBe(base);
  });

  it('无发现单价返回 undefined，无长上下文分档原样返回', () => {
    expect(selectDiscoveredPricingForInput({ longContext, inputTokens: 1 })).toBeUndefined();
    expect(selectDiscoveredPricingForInput({ discovered: base, inputTokens: 10_000_000 })).toBe(base);
  });
});
