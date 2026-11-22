/**
 * 七期能力门禁核心测试 — 默认关闭、按域放行、非法设置回落与未知动作拒绝。
 */

import { DEFAULT_CAPABILITY_SETTINGS } from '../../../../../../../shared/ide/capabilitySettings';
import { DEFAULT_PHASE7_CAPABILITY_SETTINGS } from '../../../../../../../shared/ide/capabilityPhase7Settings';
import { readCapabilitySettings } from '../../../../../aiRuntime/ide/settings/capabilitySettingsCore';
import {
  evaluatePhase7FeatureGate,
  readPhase7GateSettings,
  resolvePhase7GateSettings,
} from '../phase7FeatureGateCore';

jest.mock('../../../../../aiRuntime/ide/settings/capabilitySettingsCore', () => ({
  readCapabilitySettings: jest.fn(),
}));

/** 被模拟的能力设置读取器 */
const mockedReadCapabilitySettings = readCapabilitySettings as jest.MockedFunction<
  typeof readCapabilitySettings
>;

/** 构造读取器返回值（默认全部关闭） */
function readerSettings(): typeof DEFAULT_CAPABILITY_SETTINGS {
  return { ...DEFAULT_CAPABILITY_SETTINGS, phase7: DEFAULT_PHASE7_CAPABILITY_SETTINGS };
}

beforeEach(() => {
  mockedReadCapabilitySettings.mockReset();
  mockedReadCapabilitySettings.mockReturnValue(readerSettings());
});

describe('七期能力门禁默认关闭', () => {
  it('默认设置下拒绝 Eval 运行但放行状态查询', () => {
    /** 运行判定 */
    const runDecision = evaluatePhase7FeatureGate({ domain: 'eval', action: 'run' });
    expect(runDecision).toMatchObject({ allowed: false, code: 'disabled' });

    /** 状态判定 */
    const statusDecision = evaluatePhase7FeatureGate({ domain: 'eval', action: 'status' });
    expect(statusDecision).toEqual({ allowed: true });

    /** 健康判定 */
    const healthDecision = evaluatePhase7FeatureGate({ domain: 'eval', action: 'health' });
    expect(healthDecision).toEqual({ allowed: true });
  });

  it('默认设置下拒绝预测启动与专业工具提交', () => {
    expect(evaluatePhase7FeatureGate({ domain: 'predict', action: 'start' })).toMatchObject({
      allowed: false,
      code: 'disabled',
    });
    expect(evaluatePhase7FeatureGate({ domain: 'proTools', action: 'submit' })).toMatchObject({
      allowed: false,
      code: 'disabled',
    });
  });
});

describe('七期能力门禁启用放行', () => {
  it('启用 Eval 后放行运行', () => {
    /** 启用 Eval 的设置 */
    const settings = { eval: { enabled: true } };
    expect(evaluatePhase7FeatureGate({ domain: 'eval', action: 'run', settings })).toEqual({
      allowed: true,
    });
  });

  it('按域独立生效：仅启用预测时其他域仍拒绝', () => {
    /** 仅启用预测的设置 */
    const settings = { predict: { enabled: true } };
    expect(evaluatePhase7FeatureGate({ domain: 'predict', action: 'start', settings })).toEqual({
      allowed: true,
    });
    expect(evaluatePhase7FeatureGate({ domain: 'eval', action: 'run', settings })).toMatchObject({
      allowed: false,
      code: 'disabled',
    });
    expect(evaluatePhase7FeatureGate({ domain: 'ovnfs', action: 'write', settings })).toMatchObject({
      allowed: false,
      code: 'disabled',
    });
  });

  it('WebKit 按需安装策略放行安装动作', () => {
    /** 按需安装策略 */
    const onDemand = { webkit: { installPolicy: 'on-demand' } };
    /** 手动安装策略 */
    const manual = { webkit: { installPolicy: 'manual' } };
    expect(evaluatePhase7FeatureGate({ domain: 'webkit', action: 'install', settings: onDemand })).toEqual({
      allowed: true,
    });
    expect(evaluatePhase7FeatureGate({ domain: 'webkit', action: 'install', settings: manual })).toMatchObject({
      allowed: false,
      code: 'disabled',
    });
  });

  it('Tiny 仅下载动作受网络开关约束', () => {
    /** 未开启网络下载的设置 */
    const offline = { tiny: { networkEnabled: false } };
    expect(evaluatePhase7FeatureGate({ domain: 'tiny', action: 'download', settings: offline })).toMatchObject({
      allowed: false,
      code: 'disabled',
    });
    expect(evaluatePhase7FeatureGate({ domain: 'tiny', action: 'list', settings: offline })).toEqual({
      allowed: true,
    });
  });
});

describe('七期能力门禁非法设置与未知输入', () => {
  it('非法设置回落安全默认并拒绝受控动作', () => {
    /** 归一后的非法设置 */
    const normalized = resolvePhase7GateSettings({ eval: { enabled: 'yes' } });
    expect(normalized.eval.enabled).toBe(false);
    expect(evaluatePhase7FeatureGate({ domain: 'eval', action: 'run', settings: { eval: { enabled: 'yes' } } })).toMatchObject({
      allowed: false,
      code: 'disabled',
    });
  });

  it('读取器抛出异常时回落安全默认', () => {
    mockedReadCapabilitySettings.mockImplementation(() => {
      throw new Error('store unavailable');
    });
    expect(readPhase7GateSettings()).toEqual(DEFAULT_PHASE7_CAPABILITY_SETTINGS);
  });

  it('读取器返回损坏分区时回落安全默认', () => {
    mockedReadCapabilitySettings.mockReturnValue({
      ...readerSettings(),
      phase7: { eval: { enabled: 'yes' } } as never,
    });
    expect(evaluatePhase7FeatureGate({ domain: 'eval', action: 'run' })).toMatchObject({
      allowed: false,
      code: 'disabled',
    });
  });

  it('未知域与未知动作一律拒绝', () => {
    expect(evaluatePhase7FeatureGate({ domain: 'nope', action: 'status' })).toMatchObject({
      allowed: false,
      code: 'denied',
    });
    expect(evaluatePhase7FeatureGate({ domain: 'eval', action: 'not-exists' })).toMatchObject({
      allowed: false,
      code: 'denied',
    });
  });

  it('缺少域或动作时拒绝', () => {
    expect(evaluatePhase7FeatureGate({ domain: '', action: 'status' })).toMatchObject({
      allowed: false,
      code: 'denied',
    });
    expect(evaluatePhase7FeatureGate({ domain: 'eval', action: '' })).toMatchObject({
      allowed: false,
      code: 'denied',
    });
  });

  it('显式注入设置优先于读取器', () => {
    /** 显式启用 Eval 的设置 */
    const injected = { eval: { enabled: true } };
    expect(evaluatePhase7FeatureGate({ domain: 'eval', action: 'run', settings: injected })).toEqual({
      allowed: true,
    });
    expect(mockedReadCapabilitySettings).not.toHaveBeenCalled();
  });
});
