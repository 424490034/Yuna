/**
 * info 上下文占用分级纯函数测试
 * 覆盖 0 / 百分比边界 / 超限 / 绝对 token 双阈值 / 分母缺失 / 负值 / NaN
 */
import { describe, expect, it } from '@jest/globals';
import { CONTEXT_LEVEL_THRESHOLDS, resolveContextLevel } from '../contextLevel';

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
