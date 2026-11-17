/**
 * subagentWorkerHost 设置读取回归：worker 开关必须从设置的 agent 域读取。
 */

/** 设置快照（测试逐项覆盖） */
const mockSettingsState: { agent: Record<string, unknown> } = { agent: {} };

jest.mock('../../chat/ideYunaSettingsStore', () => ({
  readIdeYunaAgentSettings: () => mockSettingsState.agent,
}));

import { readSubagentWorkerSettings } from './subagentWorkerHost';

describe('readSubagentWorkerSettings', () => {
  beforeEach(() => {
    mockSettingsState.agent = {};
  });

  it('读取 agent.subagentWorker 开关与上限', () => {
    mockSettingsState.agent = {
      subagentWorker: { enabled: true, maxWorkers: 2, idleTimeoutMs: 30000 },
    };
    const settings = readSubagentWorkerSettings();
    expect(settings.enabled).toBe(true);
    expect(settings.maxWorkers).toBe(2);
    expect(settings.idleTimeoutMs).toBe(30000);
  });

  it('未配置时默认关闭', () => {
    const settings = readSubagentWorkerSettings();
    expect(settings.enabled).toBe(false);
    expect(settings.maxWorkers).toBeGreaterThan(0);
  });
});
