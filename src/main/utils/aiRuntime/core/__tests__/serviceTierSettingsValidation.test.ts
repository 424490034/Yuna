/**
 * @jest-environment node
 */
// 服务等级设置归一与校验：旧标量迁移、按族枚举、未知族/未知值拒绝。
import {
  normalizeServiceTierSetting,
  validateServiceTierSetting,
} from '../serviceTierSettingsValidationCore';

describe('服务等级设置归一', () => {
  it('旧标量迁移为按族映射', () => {
    expect(normalizeServiceTierSetting(' priority ')).toEqual({
      openai: 'priority',
      anthropic: 'priority',
      google: 'priority',
    });
    expect(normalizeServiceTierSetting('openai-only')).toEqual({ openai: 'priority' });
    expect(normalizeServiceTierSetting('claude-only')).toEqual({ anthropic: 'priority' });
    expect(normalizeServiceTierSetting('flex')).toEqual({ openai: 'flex', google: 'flex' });
  });

  it('none 与空串归一为三族 none', () => {
    const expected = { openai: 'none', anthropic: 'none', google: 'none' };
    expect(normalizeServiceTierSetting('none')).toEqual(expected);
    expect(normalizeServiceTierSetting('')).toEqual(expected);
  });

  it('未知标量保留供校验拒绝', () => {
    expect(normalizeServiceTierSetting('bogus')).toEqual({ openai: 'bogus' });
  });

  it('对象形态保持原样', () => {
    const value = { openai: 'auto', google: 'none' };
    expect(normalizeServiceTierSetting(value)).toBe(value);
  });
});

describe('服务等级设置校验', () => {
  it('接受各族枚举内取值与 none', () => {
    expect(() =>
      validateServiceTierSetting({ openai: 'ultrafast', anthropic: 'none', google: 'flex' }),
    ).not.toThrow();
  });

  it('拒绝未知供应商族', () => {
    expect(() => validateServiceTierSetting({ mistral: 'priority' })).toThrow(/未知供应商族/);
  });

  it('拒绝族内不支持的等级', () => {
    expect(() => validateServiceTierSetting({ google: 'ultrafast' })).toThrow(/不支持服务等级/);
    expect(() => validateServiceTierSetting({ anthropic: 'flex' })).toThrow(/不支持服务等级/);
  });

  it('拒绝未知等级与非对象', () => {
    expect(() => validateServiceTierSetting({ openai: 'bogus' })).toThrow(/不支持服务等级/);
    expect(() => validateServiceTierSetting('priority')).toThrow(/映射对象/);
    expect(() => validateServiceTierSetting(null)).toThrow(/映射对象/);
  });

  it('未知标量归一后同样被拒绝', () => {
    expect(() => validateServiceTierSetting(normalizeServiceTierSetting('bogus'))).toThrow(
      /不支持服务等级/,
    );
  });
});
