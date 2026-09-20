import {
  getIdeYunaSettingsStore,
  IDE_YUNA_SETTINGS_GLOBAL_KEY,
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
