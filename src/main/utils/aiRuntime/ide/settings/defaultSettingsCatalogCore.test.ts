// info 核心设置目录：默认值单一真源 + 幂等注册
import { registerCoreSettings, coreSettingIds } from './defaultSettingsCatalogCore';
import { lookupSetting, clearSettingsForTests } from './settingsRegistryCore';

// info 每个用例前清空注册表
beforeEach(() => {
  clearSettingsForTests();
});

describe('defaultSettingsCatalogCore', () => {
  it('注册后核心设置默认值与既有约定一致', () => {
    registerCoreSettings();
    expect(lookupSetting('agent.xdevTools')?.default).toBe(true);
    expect(lookupSetting('agent.xdevDocs')?.default).toBe('catalog');
    expect(lookupSetting('agent.xdevInlineDevices')?.default).toEqual([]);
    expect(lookupSetting('agent.shellPermissionMode')?.default).toBe('always');
    expect(lookupSetting('agent.workpoolMaxConcurrency')?.default).toBe(4);
    expect(lookupSetting('agent.backgroundForkAgent')?.default).toBe(false);
  });

  it('重复注册幂等（不抛错）', () => {
    registerCoreSettings();
    expect(() => registerCoreSettings()).not.toThrow();
    expect(lookupSetting('agent.xdevTools')).toBeDefined();
  });

  it('全部核心设置 id 为点分且可查询', () => {
    registerCoreSettings();
    for (const id of coreSettingIds()) {
      expect(id.includes('.')).toBe(true);
      expect(lookupSetting(id)).toBeDefined();
    }
  });

  it('凭证类设置项被标记为 credential', () => {
    registerCoreSettings();
    expect(lookupSetting('openAI.apiKey')?.isCredential).toBe(true);
    expect(lookupSetting('agent.xdevTools')?.isCredential).toBe(false);
  });
});
