/**
 * 自动更新设置读取测试：从 IDE 设置存储读取 autoUpdate 域，异常回落默认。
 */
import { StoreStorageKey } from '../../../../consts';
import { getIdeYunaSettingsStore } from '../../../aiRuntime/ide/chat/ideYunaSettingsStore';
import { readAutoUpdateSettings } from '../autoUpdateSettings';

describe('readAutoUpdateSettings', () => {
  it('读取已保存的 enabled 与 allowDifferential', () => {
    getIdeYunaSettingsStore().set(StoreStorageKey.IdeYunaSettingsStore, {
      autoUpdate: { enabled: false, allowDifferential: false },
    });
    expect(readAutoUpdateSettings()).toEqual({ enabled: false, allowDifferential: false });
  });

  it('未保存过 autoUpdate 域时返回默认启用', () => {
    getIdeYunaSettingsStore().set(StoreStorageKey.IdeYunaSettingsStore, {});
    expect(readAutoUpdateSettings()).toEqual({ enabled: true, allowDifferential: true });
  });

  it('设置存储读取抛错时回落默认值', () => {
    const store = getIdeYunaSettingsStore();
    const spy = jest.spyOn(store, 'get').mockImplementation(() => {
      throw new Error('storage unavailable');
    });
    expect(readAutoUpdateSettings()).toEqual({ enabled: true, allowDifferential: true });
    spy.mockRestore();
  });
});
