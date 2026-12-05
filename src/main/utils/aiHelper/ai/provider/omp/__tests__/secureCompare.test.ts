/**
 * OAuth state 恒定时间比较单测：等长/不等长/超长/Unicode 均正确且无异常。
 *
 * @jest-environment node
 */
import { timingSafeEqualBytes, timingSafeEqualString } from '../secureCompare';

describe('secureCompare', () => {
  it('等长且相同返回 true', () => {
    const encoder = new TextEncoder();
    expect(timingSafeEqualBytes(encoder.encode('state-abc'), encoder.encode('state-abc'))).toBe(true);
    expect(timingSafeEqualString('state-abc', 'state-abc')).toBe(true);
  });

  it('等长但不同返回 false', () => {
    expect(timingSafeEqualString('state-abc', 'state-abd')).toBe(false);
  });

  it('不等长返回 false 且不因长度短路抛错', () => {
    expect(timingSafeEqualString('short', 'longer-state')).toBe(false);
    expect(timingSafeEqualString('', 'non-empty')).toBe(false);
    expect(timingSafeEqualString('non-empty', '')).toBe(false);
  });

  it('超长输入与 Unicode 输入均按字节比较且无异常', () => {
    const longA = 'a'.repeat(10_000);
    const longB = 'a'.repeat(9_999) + 'b';
    expect(timingSafeEqualString(longA, longA)).toBe(true);
    expect(timingSafeEqualString(longA, longB)).toBe(false);
    expect(timingSafeEqualString('状态-一', '状态-一')).toBe(true);
    expect(timingSafeEqualString('状态-一', '状态-二')).toBe(false);
  });
});
