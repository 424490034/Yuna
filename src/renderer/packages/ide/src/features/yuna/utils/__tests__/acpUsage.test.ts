// info acpUsage 测试：缺 used 隐藏 / 有上限算 ratio / 无上限仅已用

import { computeUsageDisplay, formatTokenCount } from '../../../../../../agent-chat/src/utils/acpUsage';

describe('computeUsageDisplay', () => {
  it('缺 used 整块隐藏', () => {
    expect(computeUsageDisplay(undefined)).toEqual({ visible: false });
    expect(computeUsageDisplay({ total: 100 })).toEqual({ visible: false });
    expect(computeUsageDisplay({ used: -1 })).toEqual({ visible: false });
  });

  it('有上限时算填充比例（clamp 0~1）', () => {
    expect(computeUsageDisplay({ used: 25, total: 100 })).toEqual({
      visible: true,
      used: 25,
      total: 100,
      ratio: 0.25,
    });
    expect(computeUsageDisplay({ used: 200, total: 100 }).ratio).toBe(1);
  });

  it('无上限仅展示已用数值', () => {
    expect(computeUsageDisplay({ used: 42 })).toEqual({ visible: true, used: 42 });
    expect(computeUsageDisplay({ used: 42, total: 0 })).toEqual({ visible: true, used: 42 });
  });
});

describe('formatTokenCount', () => {
  it('K/M 后缀与小数规则', () => {
    expect(formatTokenCount(42, 'en-US')).toBe('42');
    expect(formatTokenCount(1500, 'en-US')).toBe('1.5K');
    expect(formatTokenCount(2_000_000, 'en-US')).toBe('2.0M');
  });

  it('hideZeroDecimals 省略 .0', () => {
    expect(formatTokenCount(1_000_000, 'en-US', true)).toBe('1M');
    expect(formatTokenCount(1_500_000, 'en-US', true)).toBe('1.5M');
  });
});
