// info 等待窗口设置共享归一化测试：默认值、非法值、上下界与快照读取

import {
  WAIT_WINDOW_DEFAULT_MS,
  WAIT_WINDOW_MAX_MS,
  normalizeWaitWindowMs,
  readWaitWindowMsFromSettings,
} from '../waitWindowSetting';

describe('normalizeWaitWindowMs', () => {
  it('缺省与非法值归一为 0（沿用默认行为）', () => {
    expect(normalizeWaitWindowMs(undefined)).toBe(WAIT_WINDOW_DEFAULT_MS);
    expect(normalizeWaitWindowMs(null)).toBe(0);
    expect(normalizeWaitWindowMs(Number.NaN)).toBe(0);
    expect(normalizeWaitWindowMs(Number.POSITIVE_INFINITY)).toBe(0);
    expect(normalizeWaitWindowMs('600000')).toBe(0);
    expect(normalizeWaitWindowMs(-1)).toBe(0);
  });

  it('有效值取整并钳制到定时器上限', () => {
    expect(normalizeWaitWindowMs(120_000)).toBe(120_000);
    expect(normalizeWaitWindowMs(120_000.9)).toBe(120_000);
    expect(normalizeWaitWindowMs(WAIT_WINDOW_MAX_MS + 1)).toBe(WAIT_WINDOW_MAX_MS);
  });
});

describe('readWaitWindowMsFromSettings', () => {
  it('读取根域 wait.windowMs', () => {
    expect(readWaitWindowMsFromSettings({ wait: { windowMs: 90_000 } })).toBe(90_000);
  });

  it('域缺失或形状非法时回落 0', () => {
    expect(readWaitWindowMsFromSettings(undefined)).toBe(0);
    expect(readWaitWindowMsFromSettings({})).toBe(0);
    expect(readWaitWindowMsFromSettings({ wait: 'bad' })).toBe(0);
    expect(readWaitWindowMsFromSettings({ wait: { windowMs: 'bad' } })).toBe(0);
  });
});
