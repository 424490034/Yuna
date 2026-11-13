import { getIdeYunaSettingsStore } from '../chat/ideYunaSettingsStore';
import { StoreStorageKey } from '../../../../consts';
import { clearSettingsForTests, lookupSetting, registerSetting } from './settingsRegistryCore';
import {
  clearGlobalSettingsStoreForTests,
  persistGlobalSetting,
  readGlobalSettingsLayer,
} from './settingsStoreBackend';

describe('settingsStoreBackend', () => {
  beforeEach(() => {
    clearSettingsForTests();
    clearGlobalSettingsStoreForTests();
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

  it('读取全局层时归一化持久值', () => {
    registerSetting({
      id: 'agent.limit',
      type: 'number',
      default: 1,
      normalize: (value) => (typeof value === 'number' ? Math.max(1, Math.floor(value)) : value),
    });
    getIdeYunaSettingsStore().set(StoreStorageKey.IdeYunaSettingsStore, {
      agent: { limit: 3.9 },
    });
    const layer = readGlobalSettingsLayer();
    expect(layer.get('agent.limit')).toBe(3);
  });

  it('读取非法持久值跳过并告警一次（不阻塞加载）', () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    registerSetting({ id: 'agent.limit', type: 'number', default: 1 });
    getIdeYunaSettingsStore().set(StoreStorageKey.IdeYunaSettingsStore, {
      agent: { limit: 'bad' },
    });
    const first = readGlobalSettingsLayer();
    const second = readGlobalSettingsLayer();
    expect(first.has('agent.limit')).toBe(false);
    expect(second.has('agent.limit')).toBe(false);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0]?.[0])).toContain('agent.limit');
    warn.mockRestore();
  });

  it('持久化前归一化并拒绝非法值（不改动原快照）', () => {
    registerSetting({
      id: 'agent.limit',
      type: 'number',
      default: 1,
      normalize: (value) => (typeof value === 'number' ? Math.max(1, Math.floor(value)) : value),
    });
    const handle = lookupSetting('agent.limit');
    if (!handle) throw new Error('handle missing');
    persistGlobalSetting(handle, 4.8);
    const layer = readGlobalSettingsLayer();
    expect(layer.get('agent.limit')).toBe(4);
    expect(() => persistGlobalSetting(handle, 'bad')).toThrow(/Invalid value for agent\.limit/);
    expect(readGlobalSettingsLayer().get('agent.limit')).toBe(4);
  });
});
