import { SettingMenuType } from '../../features/settings/consts/menuSystemType';
import { DesktopAppShortcutData } from '../../features/settings/pages/DesktopAppShortcut/consts/desktopAppShortcut';
import { YuanShortcutData } from '../../features/settings/pages/YuanPlatformShortcut/consts/yuanShortcut';
import { SettingsMenuKeys } from './SettingsMenuKeys';

export const Apps = [
  {
    type: SettingMenuType.Tile,
    name: '应用快捷键启动',
    desc: '系统桌面应用程序快捷启动配置',
    icon: '',
    menuKey: SettingsMenuKeys.DesktopAppShortcut,
    childMenu: [
      {
        type: SettingMenuType.CustomComp,
        menuKey: SettingsMenuKeys.YuanPlatformShortcut,
        // info 自定义菜单注册
        childMenu: YuanShortcutData,
      },
      {
        type: SettingMenuType.CustomComp,
        menuKey: SettingsMenuKeys.DesktopAppShortcut,
        // info 自定义菜单注册
        childMenu: DesktopAppShortcutData,
      },
    ],
  },
  {
    type: SettingMenuType.TileApp,
    name: '外部访问安全',
    desc: '外部局域网访问的 TOTP 二次验证管理',
    icon: 'security',
    menuKey: SettingsMenuKeys.Security,
    childMenu: [
      {
        type: SettingMenuType.CustomComp,
        menuKey: SettingsMenuKeys.Security,
        childMenu: [],
      },
    ],
  },
];
