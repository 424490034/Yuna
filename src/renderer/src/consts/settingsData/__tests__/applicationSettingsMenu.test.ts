import { System } from '../System';
import { SettingsMenuKeys } from '../SettingsMenuKeys';
import { SettingMenuType } from '../../../features/settings/consts/menuSystemType';
import type { SettingSubMenuType } from '../../../features/settings/types';

describe('应用设置菜单注册', () => {
  it('系统分类包含应用设置入口与自定义内容子菜单', () => {
    const menus = System as unknown as SettingSubMenuType[];
    const tile = menus.find(
      (item) => item.menuKey === SettingsMenuKeys.ApplicationSettings,
    );

    expect(tile?.name).toBe('应用设置');
    expect(tile?.type).toBe(SettingMenuType.Tile);
    expect(tile?.childMenu?.[0]?.type).toBe(SettingMenuType.CustomComp);
    expect(tile?.childMenu?.[0]?.menuKey).toBe(
      SettingsMenuKeys.ApplicationSettings,
    );
  });
});
