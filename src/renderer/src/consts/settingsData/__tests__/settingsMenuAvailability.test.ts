import SettingsData from '../index';
import { System } from '../System';
import { Apps } from '../Apps';
import { Personalisation } from '../Personalisation';
import { WindowsUpdate } from '../WindowsUpdate';
import { SettingsMenuKeys } from '../SettingsMenuKeys';
import { SettingMenuType } from '../../../features/settings/consts/menuSystemType';
import type { SettingSubMenuType } from '../../../features/settings/types';

/** 将菜单数据收窄为可检查的条目数组 */
const asItems = (items: unknown[]): SettingSubMenuType[] =>
  items as SettingSubMenuType[];

describe('桌面设置仅展示有真实功能的入口', () => {
  it('只保留系统、个性化、应用与系统更新四个分类', () => {
    expect(Object.keys(SettingsData)).toEqual([
      'System',
      'Personalisation',
      'Apps',
      'Windows Update',
    ]);
  });

  it('系统分类只保留真实更新摘要与可用的应用设置', () => {
    const items = asItems(System);
    expect(items.map((item) => item.type)).toEqual([
      SettingMenuType.SysTop,
      SettingMenuType.Tile,
    ]);
    expect(items[1].menuKey).toBe(SettingsMenuKeys.ApplicationSettings);
  });

  it('个性化分类只保留可切换壁纸的主题选择区', () => {
    const items = asItems(Personalisation);
    expect(items.map((item) => item.type)).toEqual([
      SettingMenuType.PersonaliseTop,
    ]);
  });

  it('应用分类只保留快捷键启动与外部访问安全', () => {
    const items = asItems(Apps);
    expect(items.map((item) => item.name)).toEqual([
      '应用快捷键启动',
      '外部访问安全',
    ]);
    expect(items.map((item) => item.menuKey)).toEqual([
      SettingsMenuKeys.DesktopAppShortcut,
      SettingsMenuKeys.Security,
    ]);
  });

  it('系统更新分类只挂载真实更新页面', () => {
    const items = asItems(WindowsUpdate);
    expect(items).toHaveLength(1);
    expect(items[0].type).toBe(SettingMenuType.CustomComp);
    expect(items[0].menuKey).toBe(SettingsMenuKeys.SystemUpdate);
  });
});
