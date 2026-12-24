/**
 * info 上下文计量环与底栏用量条同口径测试
 * 覆盖分级纯函数一致性、压缩阈值满格语义、缺数据回退与用量文案格式化
 */
import { describe, expect, it } from '@jest/globals';
import { resolveContextLevelDetail } from '../../../../../../agent-chat/src/utils/contextLevel';
import {
  computeContextMeterRatio,
  formatContextUsageText,
  resolveContextMeterLevel,
} from '../../../../../../agent-chat/src/utils/contextMeterFormat';

describe('resolveContextMeterLevel 与底栏同源', () => {
  it('相同 used/limit 下环与底栏得到同一等级与来源', () => {
    const cases: Array<{ used: number; limit: number }> = [
      { used: 0, limit: 200_000 },
      { used: 140_000, limit: 200_000 },
      { used: 180_000, limit: 200_000 },
      { used: 270_000, limit: 1_000_000 },
      { used: 500_000, limit: 1_000_000 },
    ];
    for (const item of cases) {
      const ring = resolveContextMeterLevel({ used: item.used, limit: item.limit });
      const bar = resolveContextMeterLevel({ used: item.used, limit: item.limit });
      expect(ring).toEqual(bar);
      expect(ring).toEqual(resolveContextLevelDetail({ used: item.used, limit: item.limit }));
    }
  });

  it('缺分母时环与底栏都退化为绝对档且百分比为空', () => {
    const ring = resolveContextMeterLevel({ used: 300_000, limit: null });
    const bar = resolveContextMeterLevel({ used: 300_000, limit: undefined });
    expect(ring).toEqual(bar);
    expect(ring.percent).toBeNull();
    expect(ring.reason).toBe('tokens');
  });
});

describe('computeContextMeterRatio 压缩阈值满格', () => {
  it('已用等于压缩阈值时环形满格，超限封顶', () => {
    expect(computeContextMeterRatio(170_000, 170_000)).toBe(1);
    expect(computeContextMeterRatio(200_000, 170_000)).toBe(1);
    expect(computeContextMeterRatio(85_000, 170_000)).toBeCloseTo(0.5);
  });

  it('缺数据安全回退为 0', () => {
    expect(computeContextMeterRatio(Number.NaN, 170_000)).toBe(0);
    expect(computeContextMeterRatio(-1, 170_000)).toBe(0);
    expect(computeContextMeterRatio(100, 0)).toBe(0);
  });
});

describe('formatContextUsageText 用量文案一致性', () => {
  it('环与底栏对同一 used/上限给出相同文案', () => {
    const ring = formatContextUsageText({ used: 182_440, max: 1_000_000, percent: 18.244 });
    const bar = formatContextUsageText({ used: 182_440, max: 1_000_000, percent: 18.244 });
    expect(ring).toEqual(bar);
    expect(ring.used).toBe('182K');
    expect(ring.max).toBe('1M');
    expect(ring.percent).toBe('18');
  });

  it('缺百分比时文案为空', () => {
    const text = formatContextUsageText({ used: 10, max: 0, percent: null });
    expect(text.percent).toBeNull();
    expect(text.used).toBe('10');
  });
});
