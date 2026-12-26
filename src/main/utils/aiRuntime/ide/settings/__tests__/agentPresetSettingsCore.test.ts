// info Agent 预设主进程读取测试：落盘域读取与非法值兜底

import { StoreStorageKey } from '../../../../../consts';
import { getIdeYunaSettingsStore } from '../../chat/ideYunaSettingsStore';
import { readAgentPresetSettings, readNewSessionAgentPreset } from '../agentPresetSettingsCore';

/** 写入设置根快照 */
function writeRoot(root: unknown): void {
  getIdeYunaSettingsStore().set(StoreStorageKey.IdeYunaSettingsStore, root);
}

describe('agentPresetSettingsCore', () => {
  afterEach(() => {
    getIdeYunaSettingsStore().delete(StoreStorageKey.IdeYunaSettingsStore);
  });

  it('存储缺失时默认标准模式', () => {
    writeRoot(undefined);
    expect(readAgentPresetSettings()).toEqual({ newSessionDefault: 'standard' });
    expect(readNewSessionAgentPreset()).toBe('standard');
  });

  it('读取 PTC 默认模式', () => {
    writeRoot({ agentPresets: { newSessionDefault: 'ptc' } });
    expect(readNewSessionAgentPreset()).toBe('ptc');
  });

  it('非法模式回落标准模式', () => {
    writeRoot({ agentPresets: { newSessionDefault: 'turbo' } });
    expect(readNewSessionAgentPreset()).toBe('standard');
  });
});
