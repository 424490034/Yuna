// info Agent 预设设置契约测试：默认标准模式、PTC 白名单与非法值回落

import {
  DEFAULT_AGENT_PRESET_SETTINGS,
  normalizeAgentPresetMode,
  normalizeAgentPresetSettings,
} from '../agentPresetSettings';

describe('agentPresetSettings', () => {
  it('缺失或非法值统一回落标准模式', () => {
    expect(normalizeAgentPresetMode(undefined)).toBe('standard');
    expect(normalizeAgentPresetMode('unknown')).toBe('standard');
    expect(normalizeAgentPresetMode('ptc')).toBe('ptc');
  });

  it('归一化设置域并丢弃未知字段', () => {
    expect(normalizeAgentPresetSettings({ newSessionDefault: 'ptc', ignored: true })).toEqual({
      newSessionDefault: 'ptc',
    });
    expect(normalizeAgentPresetSettings(null)).toEqual(DEFAULT_AGENT_PRESET_SETTINGS);
    expect(normalizeAgentPresetSettings('ptc')).toEqual(DEFAULT_AGENT_PRESET_SETTINGS);
  });
});
