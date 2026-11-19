/**
 * @jest-environment node
 */
// 服务等级运行时设置读取：主代理按族迁移、子调用/顾问非法值回落 inherit。
jest.mock('../ideYunaSettingsStore', () => ({
  readIdeYunaAgentSettings: jest.fn(),
}));

import { readIdeYunaAgentSettings } from '../ideYunaSettingsStore';
import { readServiceTierRuntimeSettings } from '../serviceTierRuntimeSettings';

describe('readServiceTierRuntimeSettings', () => {
  beforeEach(() => {
    jest.mocked(readIdeYunaAgentSettings).mockReset();
  });

  it('读取按族映射与单值设置', () => {
    jest.mocked(readIdeYunaAgentSettings).mockReturnValue({
      serviceTier: { openai: 'flex', google: 'priority' },
      serviceTierSubagent: 'priority',
      serviceTierAdvisor: 'inherit',
    });
    expect(readServiceTierRuntimeSettings()).toEqual({
      main: { openai: 'flex', google: 'priority' },
      subagent: 'priority',
      advisor: 'inherit',
    });
  });

  it('旧标量自动迁移为主代理按族映射', () => {
    jest.mocked(readIdeYunaAgentSettings).mockReturnValue({ serviceTier: 'priority' });
    expect(readServiceTierRuntimeSettings().main).toEqual({
      openai: 'priority',
      anthropic: 'priority',
      google: 'priority',
    });
  });

  it('非法单值设置回落 inherit，未知族值被丢弃', () => {
    jest.mocked(readIdeYunaAgentSettings).mockReturnValue({
      serviceTier: { openai: 'bogus' },
      serviceTierSubagent: 'bogus',
      serviceTierAdvisor: 42,
    });
    expect(readServiceTierRuntimeSettings()).toEqual({
      main: {},
      subagent: 'inherit',
      advisor: 'inherit',
    });
  });
});
