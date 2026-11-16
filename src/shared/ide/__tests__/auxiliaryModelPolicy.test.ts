/**
 * 辅助服务策略共享核心：归一、关闭、仅当前 provider 与缺省回归。
 */
import {
  DEFAULT_IDE_AUXILIARY_MODEL_POLICY,
  isIdeAuxiliaryProviderAllowed,
  isIdeAuxiliaryRequestAllowed,
  isIdeAuxiliaryServiceMode,
  normalizeIdeAuxiliaryModelPolicy,
  readIdeAuxiliaryModelPolicyFromSettings,
} from '../auxiliaryModelPolicy';

describe('辅助服务策略归一', () => {
  it('缺省与非法形状回落全部允许', () => {
    expect(normalizeIdeAuxiliaryModelPolicy(undefined)).toEqual(
      DEFAULT_IDE_AUXILIARY_MODEL_POLICY,
    );
    expect(normalizeIdeAuxiliaryModelPolicy(null)).toEqual(DEFAULT_IDE_AUXILIARY_MODEL_POLICY);
    expect(normalizeIdeAuxiliaryModelPolicy('x')).toEqual(DEFAULT_IDE_AUXILIARY_MODEL_POLICY);
    expect(normalizeIdeAuxiliaryModelPolicy([])).toEqual(DEFAULT_IDE_AUXILIARY_MODEL_POLICY);
  });

  it('合法模式逐项保留，非法模式回落 allow', () => {
    expect(
      normalizeIdeAuxiliaryModelPolicy({ judge: 'off', auxiliary: 'session-provider' }),
    ).toEqual({ judge: 'off', auxiliary: 'session-provider' });
    expect(normalizeIdeAuxiliaryModelPolicy({ judge: 'bogus', auxiliary: 1 })).toEqual({
      judge: 'allow',
      auxiliary: 'allow',
    });
  });

  it('模式白名单判定', () => {
    expect(isIdeAuxiliaryServiceMode('allow')).toBe(true);
    expect(isIdeAuxiliaryServiceMode('session-provider')).toBe(true);
    expect(isIdeAuxiliaryServiceMode('off')).toBe(true);
    expect(isIdeAuxiliaryServiceMode('offline')).toBe(false);
  });
});

describe('辅助服务策略判定', () => {
  it('allow 对任意 provider 放行', () => {
    expect(isIdeAuxiliaryProviderAllowed('allow', 'openai', 'anthropic')).toBe(true);
    expect(isIdeAuxiliaryProviderAllowed('allow')).toBe(true);
  });

  it('off 恒不放行', () => {
    expect(isIdeAuxiliaryProviderAllowed('off', 'openai', 'openai')).toBe(false);
  });

  it('仅当前 provider：provider 一致才放行，缺失或不一致失败关闭', () => {
    expect(isIdeAuxiliaryProviderAllowed('session-provider', 'OpenAI', 'openai')).toBe(true);
    expect(isIdeAuxiliaryProviderAllowed('session-provider', 'openai', 'anthropic')).toBe(false);
    expect(isIdeAuxiliaryProviderAllowed('session-provider', undefined, 'openai')).toBe(false);
    expect(isIdeAuxiliaryProviderAllowed('session-provider', 'openai', undefined)).toBe(false);
  });

  it('按类别读取对应模式', () => {
    const policy = { judge: 'off' as const, auxiliary: 'allow' as const };
    expect(isIdeAuxiliaryRequestAllowed({ policy, kind: 'judge', targetProvider: 'openai' })).toBe(
      false,
    );
    expect(
      isIdeAuxiliaryRequestAllowed({ policy, kind: 'auxiliary', targetProvider: 'openai' }),
    ).toBe(true);
  });
});

describe('辅助服务策略设置回显', () => {
  it('读取 agent.auxiliaryModelPolicy 并归一', () => {
    expect(
      readIdeAuxiliaryModelPolicyFromSettings({
        agent: { auxiliaryModelPolicy: { judge: 'off', auxiliary: 'session-provider' } },
      }),
    ).toEqual({ judge: 'off', auxiliary: 'session-provider' });
  });

  it('缺失或非法快照回落缺省', () => {
    expect(readIdeAuxiliaryModelPolicyFromSettings(undefined)).toEqual(
      DEFAULT_IDE_AUXILIARY_MODEL_POLICY,
    );
    expect(readIdeAuxiliaryModelPolicyFromSettings({ agent: 'x' })).toEqual(
      DEFAULT_IDE_AUXILIARY_MODEL_POLICY,
    );
    expect(readIdeAuxiliaryModelPolicyFromSettings({ agent: {} })).toEqual(
      DEFAULT_IDE_AUXILIARY_MODEL_POLICY,
    );
  });
});
