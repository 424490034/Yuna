/**
 * ideProviderIdentityStore — 「身份预设」域设置读取核心测试
 *
 * 覆盖 readProviderIdentitySettings：从 IDE Yuna 设置快照顶层
 * providerIdentity 键读取；非对象形状回退 undefined。
 */
import { StoreStorageKey } from '../../../../../consts';
import { getIdeYunaSettingsStore } from '../ideYunaSettingsStore';
import { readProviderIdentitySettings } from '../ideProviderIdentityStore';

/** 每例前置：清空共享 store */
beforeEach(() => {
  getIdeYunaSettingsStore().delete(StoreStorageKey.IdeYunaSettingsStore);
});

/** readProviderIdentitySettings：身份预设域读取 */
describe('readProviderIdentitySettings', () => {
  it('returns undefined when snapshot has no providerIdentity key', () => {
    getIdeYunaSettingsStore().set(StoreStorageKey.IdeYunaSettingsStore, {
      models: { entries: [] },
    });
    expect(readProviderIdentitySettings()).toBeUndefined();
  });

  it('returns the stored identity settings object', () => {
    const identity = { preset: 'claude-code', entrypoint: 'cli' };
    getIdeYunaSettingsStore().set(StoreStorageKey.IdeYunaSettingsStore, {
      providerIdentity: identity,
    });
    expect(readProviderIdentitySettings()).toEqual(identity);
  });

  it('returns undefined when providerIdentity is not an object', () => {
    getIdeYunaSettingsStore().set(StoreStorageKey.IdeYunaSettingsStore, {
      providerIdentity: 'claude-code',
    });
    expect(readProviderIdentitySettings()).toBeUndefined();
  });

  it('returns undefined when providerIdentity is an array', () => {
    getIdeYunaSettingsStore().set(StoreStorageKey.IdeYunaSettingsStore, {
      providerIdentity: [{ preset: 'claude-code' }],
    });
    expect(readProviderIdentitySettings()).toBeUndefined();
  });

  it('returns undefined when snapshot is entirely missing', () => {
    expect(readProviderIdentitySettings()).toBeUndefined();
  });

  it('reads the same process-level singleton used by IDE chat', () => {
    const identity = { preset: 'opencode', streamIncludeUsage: false };
    getIdeYunaSettingsStore().set(StoreStorageKey.IdeYunaSettingsStore, {
      providerIdentity: identity,
    });
    // 与 ideChatService 内部 ideSettingsStore 同口径（globalThis 挂载单例）
    expect(
      getIdeYunaSettingsStore().get(StoreStorageKey.IdeYunaSettingsStore),
    ).toMatchObject({ providerIdentity: identity });
    expect(readProviderIdentitySettings()).toEqual(identity);
  });
});
