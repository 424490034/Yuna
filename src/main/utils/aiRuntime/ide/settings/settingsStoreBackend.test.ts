import { getIdeYunaSettingsStore } from '../chat/ideYunaSettingsStore';
import { StoreStorageKey } from '../../../../consts';
import { clearSettingsForTests, lookupSetting, registerSetting } from './settingsRegistryCore';
import { persistGlobalSetting, readGlobalSettingsLayer } from './settingsStoreBackend';

describe('settingsStoreBackend', () => {
  beforeEach(() => {
    clearSettingsForTests();
    getIdeYunaSettingsStore().delete(StoreStorageKey.IdeYunaSettingsStore);
  });

  it('读取全局层：按点分 id 从快照嵌套取值（未持久化项跳过）', () => {
    registerSetting({ id: 'agent.xdevTools', type: 'boolean', default: true });
    registerSetting({ id: 'openAI.apiKey', type: 'string', default: '' });
    getIdeYunaSettingsStore().set(StoreStorageKey.IdeYunaSettingsStore, {
      agent: { xdevTools: false },
    });
    const layer = readGlobalSettingsLayer();
    expect(layer.get('agent.xdevTools')).toBe(false);
    expect(layer.has('openAI.apiKey')).toBe(false);
  });

  it('持久化单项：点分 id 嵌套写入，保留其他域', () => {
    registerSetting({ id: 'agent.xdevDocs', type: 'enum', default: 'catalog', enumValues: ['inline', 'catalog'] });
    getIdeYunaSettingsStore().set(StoreStorageKey.IdeYunaSettingsStore, {
      language: 'zh-CN',
      agent: { xdevTools: true },
    });
    const handle = lookupSetting('agent.xdevDocs');
    expect(handle).toBeDefined();
    persistGlobalSetting(handle!, 'inline');
    const stored = getIdeYunaSettingsStore().get(StoreStorageKey.IdeYunaSettingsStore) as Record<string, unknown>;
    expect((stored.agent as Record<string, unknown>).xdevDocs).toBe('inline');
    expect((stored.agent as Record<string, unknown>).xdevTools).toBe(true);
    expect(stored.language).toBe('zh-CN');
  });

  it('快照缺失时持久化自动补建对象层', () => {
    registerSetting({ id: 'a.b.c', type: 'number', default: 0 });
    persistGlobalSetting(lookupSetting('a.b.c')!, 7);
    const layer = readGlobalSettingsLayer();
    expect(layer.get('a.b.c')).toBe(7);
  });
});
