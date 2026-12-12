/**
 * @jest-environment node
 */
// info 长上下文倍率价档单测：阈值判定、倍率展开、非法倍率回退

import {
  applyLongContextMultiplierRates,
  isLongContextThresholdReached,
  type BaseTokenRates,
  type LongContextMultiplierSpec,
} from '../longContextCostCore';

/** 基础单价（含缓存读写腿） */
const BASE: BaseTokenRates = {
  inputPerMillion: 8,
  outputPerMillion: 40,
  cacheReadPerMillion: 0.4,
  cacheWritePerMillion: 2,
};

describe('isLongContextThresholdReached', () => {
  it('超过阈值命中；恰好等于阈值按是否含边界判定', () => {
    expect(isLongContextThresholdReached({ inputTokens: 300_000, inputThreshold: 272_000 })).toBe(
      true,
    );
    expect(isLongContextThresholdReached({ inputTokens: 272_000, inputThreshold: 272_000 })).toBe(
      false,
    );
    expect(
      isLongContextThresholdReached({
        inputTokens: 272_000,
        inputThreshold: 272_000,
        inputThresholdInclusive: true,
      }),
    ).toBe(true);
  });

  it('非法阈值或输入恒不命中', () => {
    expect(isLongContextThresholdReached({ inputTokens: 300_000, inputThreshold: 0 })).toBe(false);
    expect(isLongContextThresholdReached({ inputTokens: Number.NaN, inputThreshold: 1 })).toBe(
      false,
    );
  });
});

describe('applyLongContextMultiplierRates', () => {
  const spec: LongContextMultiplierSpec = {
    inputThreshold: 272_000,
    inputMultiplier: 2,
    outputMultiplier: 1.5,
  };

  it('未达阈值原样返回基础单价', () => {
    const rates = applyLongContextMultiplierRates({ base: BASE, spec, inputTokens: 100_000 });
    expect(rates).toEqual({ ...BASE, longContextApplied: false });
  });

  it('达阈值后输入/缓存 ×2、输出 ×1.5', () => {
    const rates = applyLongContextMultiplierRates({ base: BASE, spec, inputTokens: 300_000 });
    expect(rates).toEqual({
      inputPerMillion: 16,
      outputPerMillion: 60,
      cacheReadPerMillion: 0.8,
      cacheWritePerMillion: 4,
      longContextApplied: true,
    });
  });

  it('输出倍率缺省时沿用输入倍率', () => {
    const rates = applyLongContextMultiplierRates({
      base: BASE,
      spec: { inputThreshold: 272_000, inputMultiplier: 2 },
      inputTokens: 300_000,
    });
    expect(rates.outputPerMillion).toBe(80);
  });

  it('输入倍率非法时不加价，避免整单算成零价', () => {
    const rates = applyLongContextMultiplierRates({
      base: BASE,
      spec: { inputThreshold: 272_000, inputMultiplier: -1 },
      inputTokens: 300_000,
    });
    expect(rates).toEqual({ ...BASE, longContextApplied: false });
  });
});
