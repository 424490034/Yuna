/**
 * findSettingsCore 单测：命中阈值归一化与默认值
 * @jest-environment node
 */

import {
  DEFAULT_FIND_SETTINGS,
  normalizeFindSettings,
  shouldEnableFindTool,
} from '../findSettingsCore';

describe('normalizeFindSettings 命中阈值', () => {
  it('缺省时不携带阈值（沿用级联内置值）', () => {
    expect(normalizeFindSettings({ enabled: 'on' })).toEqual({ enabled: 'on' });
    expect(DEFAULT_FIND_SETTINGS).toEqual({ enabled: 'auto' });
  });

  it('合法阈值保留两位小数', () => {
    expect(normalizeFindSettings({ enabled: 'on', hitThreshold: 0.35 }).hitThreshold).toBe(0.35);
  });

  it('非有限/非正/超过 1 的阈值丢弃', () => {
    expect(normalizeFindSettings({ enabled: 'on', hitThreshold: 0 }).hitThreshold).toBeUndefined();
    expect(normalizeFindSettings({ enabled: 'on', hitThreshold: -0.2 }).hitThreshold).toBeUndefined();
    expect(normalizeFindSettings({ enabled: 'on', hitThreshold: 1.5 }).hitThreshold).toBeUndefined();
    expect(normalizeFindSettings({ enabled: 'on', hitThreshold: Number.NaN }).hitThreshold).toBeUndefined();
    expect(normalizeFindSettings({ enabled: 'on', hitThreshold: '0.4' }).hitThreshold).toBeUndefined();
  });

  it('阈值可执行上限由调用方再做一次夹取', () => {
    expect(normalizeFindSettings({ enabled: 'on', hitThreshold: 1 }).hitThreshold).toBe(1);
  });
});

describe('shouldEnableFindTool 启用档位', () => {
  it('显式 on 无条件注册 find（无 native judge 也启用）', () => {
    expect(shouldEnableFindTool({ enabled: 'on' }, false)).toBe(true);
    expect(shouldEnableFindTool({ enabled: 'on' }, true)).toBe(true);
  });

  it('默认 auto 无 native judge 时不注册', () => {
    expect(shouldEnableFindTool({ enabled: 'auto' }, false)).toBe(false);
    expect(shouldEnableFindTool(DEFAULT_FIND_SETTINGS, false)).toBe(false);
  });

  it('off 关闭，auto 仅在 native judge 可用时启用', () => {
    expect(shouldEnableFindTool({ enabled: 'off' }, true)).toBe(false);
    expect(shouldEnableFindTool({ enabled: 'auto' }, true)).toBe(true);
  });
});
