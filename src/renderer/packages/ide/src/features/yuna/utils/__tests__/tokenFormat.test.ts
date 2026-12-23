/**
 * info 统一 token 格式纯函数测试
 * 覆盖 0 / 千位与百万位边界 / 大数缩写 / 隐藏整数零 / 区域设置 / 负值 / NaN
 */
import { describe, expect, it } from '@jest/globals';
import { formatTokenCount, formatTokenCountShort } from '../../../../../../agent-chat/src/utils/tokenFormat';

describe('formatTokenCount', () => {
  it('零、负值与非有限值统一返回 0', () => {
    expect(formatTokenCount(0)).toBe('0');
    expect(formatTokenCount(-1)).toBe('0');
    expect(formatTokenCount(Number.NaN)).toBe('0');
    expect(formatTokenCount(Number.POSITIVE_INFINITY)).toBe('0');
    expect(formatTokenCount(Number.NEGATIVE_INFINITY)).toBe('0');
  });

  it('千位边界按 K 缩写并做钳制', () => {
    expect(formatTokenCount(999, { locale: 'en-US' })).toBe('999');
    expect(formatTokenCount(1000, { locale: 'en-US' })).toBe('1.0K');
    expect(formatTokenCount(1500, { locale: 'en-US' })).toBe('1.5K');
    expect(formatTokenCount(150_000, { locale: 'en-US' })).toBe('150K');
    expect(formatTokenCount(999_999, { locale: 'en-US' })).toBe('1000K');
  });

  it('百万位边界按 M 缩写并做钳制', () => {
    expect(formatTokenCount(1_000_000, { locale: 'en-US' })).toBe('1.0M');
    expect(formatTokenCount(1_500_000, { locale: 'en-US' })).toBe('1.5M');
    expect(formatTokenCount(10_000_000, { locale: 'en-US' })).toBe('10M');
    expect(formatTokenCount(12_340_000, { locale: 'en-US' })).toBe('12M');
  });

  it('hideZeroDecimals 省略整数零', () => {
    expect(formatTokenCount(1_000_000, { locale: 'en-US', hideZeroDecimals: true })).toBe('1M');
    expect(formatTokenCount(1_500_000, { locale: 'en-US', hideZeroDecimals: true })).toBe('1.5M');
    expect(formatTokenCount(150_000, { locale: 'en-US', hideZeroDecimals: true })).toBe('150K');
  });

  it('透传区域设置的小数分隔符', () => {
    expect(formatTokenCount(1500, { locale: 'de-DE' })).toBe('1,5K');
  });
});

describe('formatTokenCountShort', () => {
  it('紧凑格式与隐藏整数零口径一致', () => {
    expect(formatTokenCountShort(0)).toBe('0');
    expect(formatTokenCountShort(-1)).toBe('0');
    expect(formatTokenCountShort(Number.NaN)).toBe('0');
    expect(formatTokenCountShort(999)).toBe('999');
    expect(formatTokenCountShort(1000)).toBe('1K');
    expect(formatTokenCountShort(1500)).toBe('1.5K');
    expect(formatTokenCountShort(2_000_000)).toBe('2M');
    expect(formatTokenCountShort(12_000_000)).toBe('12M');
  });
});
