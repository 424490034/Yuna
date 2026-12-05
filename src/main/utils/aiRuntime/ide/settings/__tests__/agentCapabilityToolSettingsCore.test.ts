import { normalizeAgentCapabilityToolsEnabled } from '../agentCapabilityToolSettingsCore';

describe('normalizeAgentCapabilityToolsEnabled', () => {
  it('仅 true 开启', () => {
    expect(normalizeAgentCapabilityToolsEnabled(true)).toBe(true);
  });

  it.each([false, 'true', 1, null, undefined, {}, []])('非法值关闭：%s', (raw) => {
    expect(normalizeAgentCapabilityToolsEnabled(raw)).toBe(false);
  });
});
