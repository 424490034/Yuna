/**
 * info 上下文占用分级纯函数测试
 * 覆盖 0 / 百分比边界 / 超限 / 绝对 token 双阈值 / 分母缺失 / 负值 / NaN
 */
import { describe, expect, it } from '@jest/globals';
import {
  CONTEXT_LEVEL_THRESHOLDS,
  resolveContextLevel,
  resolveContextLevelDetail,
} from '../../../../../../agent-chat/src/utils/contextLevel';

describe('resolveContextLevel', () => {
  it('零、负值与非有限值视为正常', () => {
    expect(resolveContextLevel({ used: 0, limit: 1000 })).toBe('normal');
    expect(resolveContextLevel({ used: -1, limit: 1000 })).toBe('normal');
    expect(resolveContextLevel({ used: Number.NaN, limit: 1000 })).toBe('normal');
  });

  it('百分比边界：70% 警告、90% 危险', () => {
    expect(resolveContextLevel({ used: 699, limit: 1000 })).toBe('normal');
    expect(resolveContextLevel({ used: 700, limit: 1000 })).toBe('warning');
    expect(resolveContextLevel({ used: 899, limit: 1000 })).toBe('warning');
    expect(resolveContextLevel({ used: 900, limit: 1000 })).toBe('danger');
  });

  it('超限（已用超过上限）直接危险', () => {
    expect(resolveContextLevel({ used: 1200, limit: 1000 })).toBe('danger');
  });

  it('绝对 token 双阈值：百分比低但 token 越线也升级', () => {
    expect(resolveContextLevel({ used: 269_999, limit: 1_000_000 })).toBe('normal');
    expect(resolveContextLevel({ used: 270_000, limit: 1_000_000 })).toBe('warning');
    expect(resolveContextLevel({ used: 500_000, limit: 1_000_000 })).toBe('danger');
  });

  it('分母缺失或非法时退化按绝对 token 判定', () => {
    expect(resolveContextLevel({ used: 100 })).toBe('normal');
    expect(resolveContextLevel({ used: 270_000 })).toBe('warning');
    expect(resolveContextLevel({ used: 500_000 })).toBe('danger');
    expect(resolveContextLevel({ used: 100, limit: 0 })).toBe('normal');
    expect(resolveContextLevel({ used: 100, limit: Number.NaN })).toBe('normal');
  });

  it('支持自定义阈值', () => {
    const thresholds = {
      warningPercent: 50,
      dangerPercent: 80,
      warningTokens: 100,
      dangerTokens: 200,
    };
    expect(resolveContextLevel({ used: 50, limit: 100, thresholds })).toBe('warning');
    expect(resolveContextLevel({ used: 80, limit: 100, thresholds })).toBe('danger');
  });

  it('默认阈值为 70/90 与 270K/500K', () => {
    expect(CONTEXT_LEVEL_THRESHOLDS).toEqual({
      warningPercent: 70,
      dangerPercent: 90,
      warningTokens: 270_000,
      dangerTokens: 500_000,
    });
  });
});

describe('resolveContextLevelDetail 分级来源', () => {
  it('仅百分比触发时来源为 percent', () => {
    const warning = resolveContextLevelDetail({ used: 140_000, limit: 200_000 });
    expect(warning.level).toBe('warning');
    expect(warning.reason).toBe('percent');
    expect(warning.percent).toBeCloseTo(70);

    const danger = resolveContextLevelDetail({ used: 180_000, limit: 200_000 });
    expect(danger.level).toBe('danger');
    expect(danger.reason).toBe('percent');
    expect(danger.percent).toBeCloseTo(90);
  });

  it('仅 token 绝对档触发时来源为 tokens', () => {
    const warning = resolveContextLevelDetail({ used: 270_000, limit: 1_000_000 });
    expect(warning.level).toBe('warning');
    expect(warning.reason).toBe('tokens');

    const danger = resolveContextLevelDetail({ used: 500_000, limit: 1_000_000 });
    expect(danger.level).toBe('danger');
    expect(danger.reason).toBe('tokens');
  });

  it('两档同时越线时按先到者归因', () => {
    // info 百分比危险线 450K 先于绝对档 500K
    const percentFirst = resolveContextLevelDetail({ used: 500_000, limit: 500_000 });
    expect(percentFirst.level).toBe('danger');
    expect(percentFirst.reason).toBe('percent');

    // info 绝对档 500K 先于百分比危险线 540K
    const tokensFirst = resolveContextLevelDetail({ used: 600_000, limit: 600_000 });
    expect(tokensFirst.level).toBe('danger');
    expect(tokensFirst.reason).toBe('tokens');
  });

  it('满格：已用等于压缩阈值即 100% 危险', () => {
    const full = resolveContextLevelDetail({ used: 170_000, limit: 170_000 });
    expect(full.level).toBe('danger');
    expect(full.reason).toBe('percent');
    expect(full.percent).toBeCloseTo(100);
  });

  it('缺数据安全回退：非法用量归零、缺失分母仅走绝对档', () => {
    const missingLimit = resolveContextLevelDetail({ used: 280_000, limit: null });
    expect(missingLimit.level).toBe('warning');
    expect(missingLimit.reason).toBe('tokens');
    expect(missingLimit.percent).toBeNull();

    const invalid = resolveContextLevelDetail({ used: Number.NaN, limit: Number.NaN });
    expect(invalid.level).toBe('normal');
    expect(invalid.reason).toBe('none');
    expect(invalid.percent).toBeNull();
  });
});
