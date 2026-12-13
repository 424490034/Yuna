/**
 * cacheRetentionConfigCore 测试：配置值域、per-agent 覆盖校验、生效解析与 TTL 决策
 *
 * @jest-environment node
 */

import {
  CACHE_RETENTION_SETTING_VALUES,
  isCacheRetentionSettingValue,
  resolveAgentCacheRetentionMode,
  resolveCacheRetentionSetting,
  resolvePromptCacheRetention,
  toCacheRetentionMode,
  validateAgentCacheRetentionOverrides,
} from '../cacheRetentionConfigCore';

describe('配置值域', () => {
  it('值域为 auto/short/long/none', () => {
    expect(CACHE_RETENTION_SETTING_VALUES).toEqual(['auto', 'short', 'long', 'none']);
    expect(isCacheRetentionSettingValue('auto')).toBe(true);
    expect(isCacheRetentionSettingValue('short')).toBe(true);
    expect(isCacheRetentionSettingValue('long')).toBe(true);
    expect(isCacheRetentionSettingValue('none')).toBe(true);
    expect(isCacheRetentionSettingValue('1h')).toBe(false);
    expect(isCacheRetentionSettingValue(undefined)).toBe(false);
  });

  it('auto 不产生运行时模式，其余原样', () => {
    expect(toCacheRetentionMode('auto')).toBeUndefined();
    expect(toCacheRetentionMode('short')).toBe('short');
    expect(toCacheRetentionMode('long')).toBe('long');
    expect(toCacheRetentionMode('none')).toBe('none');
    expect(toCacheRetentionMode('bogus')).toBeUndefined();
  });
});

describe('validateAgentCacheRetentionOverrides', () => {
  it('缺省与空 map 返回空覆盖', () => {
    expect(validateAgentCacheRetentionOverrides(undefined)).toEqual({});
    expect(validateAgentCacheRetentionOverrides(null)).toEqual({});
    expect(validateAgentCacheRetentionOverrides({})).toEqual({});
  });

  it('null 条目清除低优先项，不产出键', () => {
    expect(
      validateAgentCacheRetentionOverrides({ planner: 'long', reviewer: null }),
    ).toEqual({ planner: 'long' });
  });

  it('非法容器与非法值抛错', () => {
    expect(() => validateAgentCacheRetentionOverrides([])).toThrow(/an array/);
    expect(() => validateAgentCacheRetentionOverrides('x')).toThrow(/a string/);
    expect(() =>
      validateAgentCacheRetentionOverrides({ planner: 'mostly' }),
    ).toThrow(/planner/);
  });
});

describe('生效配置解析', () => {
  it('精确 agent 覆盖优先于 provider 级设置', () => {
    expect(
      resolveCacheRetentionSetting({
        providerSetting: 'short',
        overrides: { planner: 'long' },
        agentName: 'planner',
      }),
    ).toBe('long');
  });

  it('无覆盖时回退 provider 级设置，非法 provider 值按未配置', () => {
    expect(
      resolveCacheRetentionSetting({ providerSetting: 'short', agentName: 'reviewer' }),
    ).toBe('short');
    expect(resolveCacheRetentionSetting({ providerSetting: 'bogus' })).toBeUndefined();
  });

  it('auto 解析为 undefined 运行时模式', () => {
    expect(resolveAgentCacheRetentionMode({ providerSetting: 'auto' })).toBeUndefined();
    expect(resolveAgentCacheRetentionMode({ providerSetting: 'long' })).toBe('long');
  });
});

describe('resolvePromptCacheRetention', () => {
  it('none 关闭断点', () => {
    expect(resolvePromptCacheRetention('none')).toEqual({ enabled: false });
  });

  it('short/long 指定 TTL，auto/未配置不指定', () => {
    expect(resolvePromptCacheRetention('short')).toEqual({ enabled: true, ttlMode: 'short' });
    expect(resolvePromptCacheRetention('long')).toEqual({ enabled: true, ttlMode: 'long' });
    expect(resolvePromptCacheRetention('auto')).toEqual({ enabled: true });
    expect(resolvePromptCacheRetention(undefined)).toEqual({ enabled: true });
  });
});
