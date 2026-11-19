/**
 * @jest-environment node
 */
// 子调用 / 顾问服务等级继承：inherit 沿用主代理、具体等级按族钳制、none 省略。
import {
  buildInheritedServiceTierProviderOptions,
  readInheritSetting,
} from '../serviceTierInheritCore';

describe('子调用服务等级继承', () => {
  it('inherit 沿用主代理当前按族选择', () => {
    const result = buildInheritedServiceTierProviderOptions({
      apiProtocol: 'openai-responses',
      setting: 'inherit',
      inherited: { openai: 'flex', google: 'priority' },
    });
    expect(result.family).toBe('openai');
    expect(result.tierByFamily).toEqual({ openai: 'flex', google: 'priority' });
    expect(result.providerOptions).toEqual({ openai: { serviceTier: 'flex' } });
    expect(result.degraded).toBe(false);
  });

  it('具体等级广播并按目标族钳制', () => {
    expect(
      buildInheritedServiceTierProviderOptions({
        apiProtocol: 'anthropic-messages',
        setting: 'priority',
        inherited: { openai: 'flex' },
      }).tierByFamily,
    ).toEqual({ openai: 'priority', anthropic: 'priority', google: 'priority' });
    expect(
      buildInheritedServiceTierProviderOptions({
        apiProtocol: 'google-gemini',
        setting: 'ultrafast',
        inherited: {},
      }).tierByFamily,
    ).toEqual({ openai: 'ultrafast' });
  });

  it('none 与未知设置不写字段', () => {
    const none = buildInheritedServiceTierProviderOptions({
      apiProtocol: 'openai-responses',
      setting: 'none',
      inherited: { openai: 'priority' },
    });
    expect(none.providerOptions).toBeUndefined();
    expect(none.omittedReason).toBe('none');
    const unknown = buildInheritedServiceTierProviderOptions({
      apiProtocol: 'openai-responses',
      setting: 'bogus',
      inherited: { openai: 'priority' },
    });
    expect(unknown.providerOptions).toEqual({ openai: { serviceTier: 'priority' } });
  });

  it('无族控制面的协议不产出字段', () => {
    const result = buildInheritedServiceTierProviderOptions({
      apiProtocol: 'unknown-api',
      setting: 'priority',
      inherited: {},
    });
    expect(result.providerOptions).toBeUndefined();
    expect(result.degraded).toBe(false);
  });

  it('非 OpenAI 族当前不写 wire 字段但保留族结论', () => {
    const result = buildInheritedServiceTierProviderOptions({
      apiProtocol: 'anthropic-messages',
      setting: 'priority',
      inherited: {},
    });
    expect(result.family).toBe('anthropic');
    expect(result.providerOptions).toBeUndefined();
  });

  it('非法单值设置回落 inherit', () => {
    expect(readInheritSetting('bogus')).toBe('inherit');
    expect(readInheritSetting(undefined)).toBe('inherit');
    expect(readInheritSetting('priority')).toBe('priority');
  });
});
