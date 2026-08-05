import { SettingMenuType } from '../../features/settings/consts/menuSystemType';
import { DesktopAppShortcutData } from '../../features/settings/pages/DesktopAppShortcut/consts/desktopAppShortcut';
import { YuanShortcutData } from '../../features/settings/pages/YuanPlatformShortcut/consts/yuanShortcut';
import { SettingsMenuKeys } from './SettingsMenuKeys';

export const Apps = [
  {
    type: SettingMenuType.Tile,
    name: '安装的应用',
    desc: '卸裁和管理电脑上的应用',
    icon: '',
  },
  {
    type: SettingMenuType.Tile,
    name: '默认应用',
    desc: '根据文件和链接种类设置的默认应用，基他默认应用',
    icon: '',
  },
  {
    type: SettingMenuType.Tile,
    name: '离线地图',
    desc: '下裁、存储位置、地图更新',
    icon: '',
  },
  {
    type: SettingMenuType.Tile,
    name: '可选功能',
    desc: '为您的设备提供额外的功能',
    icon: '',
  },
  {
    type: SettingMenuType.Tile,
    name: '可打开网站的应用',
    desc: '可在应用而不是浏览器中打开的网站',
    icon: '',
  },
  {
    type: SettingMenuType.Tile,
    name: '视频播放',
    desc: '视频调整、HDR流式处理、电池选项',
    icon: '',
  },
  // {
  //   type: SettingMenuType.Tile,
  //   name: '启动',
  //   desc: '登录时自动启动的应用程序',
  //   icon: '',
  // },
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
    name: '乐享AI',
    desc: '应用全局api及密钥配置',
    icon: 'aiAgent',
    menuKey: SettingsMenuKeys.YuanPlatformAIAgentConfig,
    childMenu: [
      {
        type: SettingMenuType.CustomComp,
        menuKey: SettingsMenuKeys.YuanPlatformAIAgentConfig,
        // info 自定义菜单注册
        childMenu: DesktopAppShortcutData,
      },
    ],
  },
  {
    type: SettingMenuType.Tile,
    name: 'aiKK 人格配置',
    desc: 'AI 人格预设和人设文件生成',
    icon: '🤖',
    menuKey: SettingsMenuKeys.AIKKConfig,
    childMenu: [
      {
        type: SettingMenuType.CustomComp,
        menuKey: SettingsMenuKeys.AIKKConfig,
        childMenu: [],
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
