/**
 * 自动更新设置读取测试：默认关闭、升级一次性迁移、读取异常回落默认。
 */
import { StoreStorageKey } from '../../../../consts';
import { getIdeYunaSettingsStore } from '../../../aiRuntime/ide/chat/ideYunaSettingsStore';
import { readAutoUpdateSettings } from '../autoUpdateSettings';

describe('readAutoUpdateSettings', () => {
  it('旧快照首次读取时把开关重置为关闭并写回结构版本', () => {
    getIdeYunaSettingsStore().set(StoreStorageKey.IdeYunaSettingsStore, {
      autoUpdate: { enabled: true, allowDifferential: false },
    });
    expect(readAutoUpdateSettings()).toEqual({ enabled: false, allowDifferential: false });
    expect(getIdeYunaSettingsStore().get(StoreStorageKey.IdeYunaSettingsStore)).toEqual({
      autoUpdate: { enabled: false, allowDifferential: false, schemaVersion: 2 },
    });
  });

  it('迁移完成后用户重新开启开关不会被再次重置', () => {
    getIdeYunaSettingsStore().set(StoreStorageKey.IdeYunaSettingsStore, {
      autoUpdate: { enabled: true, schemaVersion: 2 },
    });
    expect(readAutoUpdateSettings()).toEqual({ enabled: true, allowDifferential: true });
    expect(readAutoUpdateSettings()).toEqual({ enabled: true, allowDifferential: true });
  });

  it('未保存过 autoUpdate 域时返回默认关闭并写入迁移标记', () => {
    getIdeYunaSettingsStore().set(StoreStorageKey.IdeYunaSettingsStore, {});
    expect(readAutoUpdateSettings()).toEqual({ enabled: false, allowDifferential: true });
    expect(getIdeYunaSettingsStore().get(StoreStorageKey.IdeYunaSettingsStore)).toEqual({
      autoUpdate: { enabled: false, schemaVersion: 2 },
    });
  });

  it('设置存储读取抛错时回落默认值', () => {
    const store = getIdeYunaSettingsStore();
    const spy = jest.spyOn(store, 'get').mockImplementation(() => {
      throw new Error('storage unavailable');
    });
    expect(readAutoUpdateSettings()).toEqual({ enabled: false, allowDifferential: true });
    spy.mockRestore();
  });
});
