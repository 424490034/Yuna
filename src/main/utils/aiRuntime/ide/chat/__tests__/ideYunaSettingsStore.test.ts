import Store from 'electron-store';
import {
  getIdeYunaSettingsStore,
  IDE_YUNA_SETTINGS_GLOBAL_KEY,
  readIdeYunaAgentSettings,
} from '../ideYunaSettingsStore';
import { StoreStorageKey } from '../../../../../consts';

/** getIdeYunaSettingsStore：进程级单例（跨 chunk 共享同一 electron-store 实例） */
describe('getIdeYunaSettingsStore', () => {
  it('returns the same instance across repeated calls', () => {
    const first = getIdeYunaSettingsStore();
    const second = getIdeYunaSettingsStore();
    expect(second).toBe(first);
  });

  it('mounts the instance on globalThis (cross-chunk sharing mechanism)', () => {
    const store = getIdeYunaSettingsStore();
    const mounted = (globalThis as Record<string, unknown>)[
      IDE_YUNA_SETTINGS_GLOBAL_KEY
    ];
    expect(mounted).toBe(store);
  });

  it('set/get roundtrip through the shared instance', () => {
    const store = getIdeYunaSettingsStore();
    const patch = { agent: { shellPermissionMode: 'always' } };
    store.set(StoreStorageKey.IdeYunaSettingsStore, patch);
    expect(store.get(StoreStorageKey.IdeYunaSettingsStore)).toEqual(patch);
    store.delete(StoreStorageKey.IdeYunaSettingsStore);
    expect(store.get(StoreStorageKey.IdeYunaSettingsStore)).toBeUndefined();
  });
});

describe('readIdeYunaAgentSettings 根键真实结构', () => {
  /** 原共享实例（用例结束后恢复，避免污染同文件其他用例） */
  let previousStore: Store<Record<string, unknown>> | undefined;
  /** 本用例独立内存 store（模拟 electron-store 根键结构） */
  let store: Store<Record<string, unknown>>;

  beforeEach(() => {
    const container = globalThis as unknown as Record<string, unknown>;
    previousStore = container[IDE_YUNA_SETTINGS_GLOBAL_KEY] as
      | Store<Record<string, unknown>>
      | undefined;
    store = new Store<Record<string, unknown>>({ name: 'ide-yuna-settings-test' });
    container[IDE_YUNA_SETTINGS_GLOBAL_KEY] = store;
  });

  afterEach(() => {
    const container = globalThis as unknown as Record<string, unknown>;
    if (previousStore) {
      container[IDE_YUNA_SETTINGS_GLOBAL_KEY] = previousStore;
    } else {
      delete container[IDE_YUNA_SETTINGS_GLOBAL_KEY];
    }
  });

  it('读取 IDE_YUNA_SETTINGS_STORE 根键下的 agent.*', () => {
    store.set(StoreStorageKey.IdeYunaSettingsStore, {
      agent: {
        shellPermissionMode: 'ask',
        blobBroker: { enabled: true, priority: ['self-hosted'] },
      },
    });
    expect(readIdeYunaAgentSettings()).toEqual({
      shellPermissionMode: 'ask',
      blobBroker: { enabled: true, priority: ['self-hosted'] },
    });
  });

  it('直接根键 agent.* 不存在时不误读，回退默认空对象', () => {
    store.set('agent', { shellPermissionMode: 'deny' });
    expect(readIdeYunaAgentSettings()).toEqual({});
  });

  it('IDE_YUNA_SETTINGS_STORE 内 agent 非对象或缺失时回退默认空对象', () => {
    store.set(StoreStorageKey.IdeYunaSettingsStore, { agent: [] });
    expect(readIdeYunaAgentSettings()).toEqual({});
    store.set(StoreStorageKey.IdeYunaSettingsStore, { language: 'zh-CN' });
    expect(readIdeYunaAgentSettings()).toEqual({});
    store.delete(StoreStorageKey.IdeYunaSettingsStore);
    expect(readIdeYunaAgentSettings()).toEqual({});
  });
});
