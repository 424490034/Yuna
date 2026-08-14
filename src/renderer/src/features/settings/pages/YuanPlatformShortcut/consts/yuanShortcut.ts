import {
  AllApplication,
  DoubleLeft,
  DoubleRight,
  Extend,
  Film,
  Play,
  Power,
  ToLeft,
  ToRight,
  Windows,
} from '@icon-park/react';
import { SettingsMenuKeys } from '../../../../../consts/settingsData/SettingsMenuKeys';
import { SettingMenuType } from '../../../consts/menuSystemType';
import { SettingSubMenuType } from '../../../types';
import { ShortcutStartMap } from '../../../../../../../main/utils/nodeServer/types/desktopLnk/ShortcutStartMap';

export enum YuanShortcut {
  YuanPlatform = 'YUAN_PLATFORM',
  WallpaperShortcut = 'WALLPAPER_SHORTCUT',
  YuanSystemShortcut = 'YUAN_SYSTEM_SHORTCUT',
  YuanMediaShortcut = 'YUAN_MEDIA_SHORTCUT',
}

export const YuanShortcutDict = {
  [YuanShortcut.YuanPlatform]: {
    name: 'Yuna',
    desc: '软件唤醒/后台、全屏',
    icon: '',
  },
  [YuanShortcut.WallpaperShortcut]: {
    name: '乐享壁纸',
    desc: '开启/关闭乐享壁纸、播放/暂停、上一个、下一个',
    icon: '',
  },
  [YuanShortcut.YuanSystemShortcut]: {
    name: '系统应用',
    desc: '电脑截图、我的电脑、回收站、控制面板、网络和共享中心、资源管理器、系统设置、用户文件夹',
    icon: '',
  },
  [YuanShortcut.YuanMediaShortcut]: {
    name: '媒体应用',
    desc: '屏幕录制、屏幕截图、全局音视频切换',
    icon: '',
  },
};

export const YuanShortcutData: SettingSubMenuType[] = [
  {
    type: SettingMenuType.SubHeading,
    name: '软件应用',
  },
  {
    ...YuanShortcutDict[YuanShortcut.YuanPlatform],
    type: SettingMenuType.TileApp,
    menuKey: SettingsMenuKeys.YuanPlatformAppShortcutConfig,
    icon: 'yuna',
    childMenu: [
      {
        name: '软件最大化/最小化',
        desc: '软件唤醒至前排、睡眠至后台',
        type: SettingMenuType.BuiltinShortcutInlineApp,
        icon: AllApplication,
        params: {
          shortcutKey: ShortcutStartMap.YuanMaxOrMin,
          inside: true,
        },
      },
      {
        type: SettingMenuType.BuiltinShortcutInlineApp,
        name: '软件全屏',
        desc: ' ',
        icon: Extend,
        params: {
          shortcutKey: ShortcutStartMap.YuanFullScreen,
          inside: true,
        },
      },
    ],
  },
  {
    ...YuanShortcutDict[YuanShortcut.WallpaperShortcut],
    type: SettingMenuType.TileApp,
    icon: 'desktops',
    menuKey: SettingsMenuKeys.WallpaperShortcutConfig,
    childMenu: [
      {
        type: SettingMenuType.BuiltinShortcutInlineApp,
        name: '启动/关闭',
        desc: '开启/关闭乐享壁纸',
        icon: Power,
        params: {
          shortcutKey: ShortcutStartMap.WallpaperOpenOrClose,
          inside: true,
        },
      },
      {
        type: SettingMenuType.BuiltinShortcutInlineApp,
        name: '壁纸后退',
        desc: '乐享壁纸后退播放',
        icon: DoubleLeft,
        params: {
          shortcutKey: ShortcutStartMap.WallpaperBackPlays,
          inside: true,
        },
      },
      {
        type: SettingMenuType.BuiltinShortcutInlineApp,
        name: '播放/暂停',
        desc: '播放/暂停乐享壁纸',
        icon: Play,
        params: {
          shortcutKey: ShortcutStartMap.WallpaperRunOrPause,
          inside: true,
        },
      },
      {
        type: SettingMenuType.BuiltinShortcutInlineApp,
        name: '壁纸快进',
        desc: '乐享壁纸快进播放',
        icon: DoubleRight,
        params: {
          shortcutKey: ShortcutStartMap.WallpaperFastForWordPlays,
          inside: true,
        },
      },

      {
        type: SettingMenuType.BuiltinShortcutInlineApp,
        name: '上一个乐享壁纸',
        desc: '切换到上一个乐享壁纸进行播放',
        icon: ToLeft,
        params: {
          shortcutKey: ShortcutStartMap.WallpaperLast,
          inside: true,
        },
      },
      {
        type: SettingMenuType.BuiltinShortcutInlineApp,
        name: '下一个乐享壁纸',
        desc: '切换到下一个乐享壁纸进行播放',
        icon: ToRight,
        params: {
          shortcutKey: ShortcutStartMap.WallpaperNext,
          inside: true,
        },
      },
    ],
  },
  {
    ...YuanShortcutDict[YuanShortcut.YuanSystemShortcut],
    type: SettingMenuType.TileIconPack,
    icon: Windows,
    menuKey: SettingsMenuKeys.YuanSystemShortcutConfig,
    childMenu: [
      {
        type: SettingMenuType.BuiltinShortcutInlineApp,
        name: '我的电脑',
        icon: 'myComputer',
        params: {
          shortcutKey: ShortcutStartMap.MyComputerShortcut,
          inside: true,
        },
      },
      {
        type: SettingMenuType.BuiltinShortcutInlineApp,
        name: '回收站',
        icon: 'bin0',
        params: {
          shortcutKey: ShortcutStartMap.RecycleBinShortcut,
          inside: true,
        },
      },
      {
        type: SettingMenuType.BuiltinShortcutInlineApp,
        name: '控制面板',
        icon: 'controlBoard',
        params: {
          shortcutKey: ShortcutStartMap.ControlPanelShortcut,
          inside: true,
        },
      },
      {
        type: SettingMenuType.BuiltinShortcutInlineApp,
        name: '网络和共享中心',
        icon: 'newwork',
        params: {
          shortcutKey: ShortcutStartMap.NetworkShortcut,
          inside: true,
        },
      },
      {
        type: SettingMenuType.BuiltinShortcutInlineApp,
        name: '资源管理器',
        icon: 'explorer',
        params: {
          shortcutKey: ShortcutStartMap.FileExplorerShortcut,
          inside: true,
        },
      },
      {
        type: SettingMenuType.BuiltinShortcutInlineApp,
        name: '系统设置',
        icon: 'settings',
        params: {
          shortcutKey: ShortcutStartMap.SettingsShortcut,
          inside: true,
        },
      },
      {
        type: SettingMenuType.BuiltinShortcutInlineApp,
        name: '用户文件夹',
        icon: 'explorer',
        params: {
          shortcutKey: ShortcutStartMap.UserProfilesShortcut,
          inside: true,
        },
      },
    ],
  },
  {
    ...YuanShortcutDict[YuanShortcut.YuanMediaShortcut],
    type: SettingMenuType.TileIconPack,
    icon: Film,
    menuKey: SettingsMenuKeys.YuanSystemShortcutConfig,
    childMenu: [
      {
        type: SettingMenuType.BuiltinShortcutInlineApp,
        name: '屏幕录制',
        icon: 'folder_video',
        desc: '开启时,会选择当前鼠标所在显示器进行录制',
        params: {
          shortcutKey: ShortcutStartMap.RecorderFullScreenShortcut,
          inside: true,
        },
      },
      {
        type: SettingMenuType.BuiltinShortcutInlineApp,
        name: '屏幕截图',
        desc: '开启时,会选择当前鼠标所在显示器进行截图',
        icon: 'imageAndVideo',
        params: {
          shortcutKey: ShortcutStartMap.ScreenshotsShortcut,
          inside: true,
        },
      },

      {
        type: SettingMenuType.BuiltinShortcutInlineApp,
        name: '全局音视频上一曲',
        desc: '开启时,可使用全局快捷键进行系统级音视频上一曲',
        icon: 'imageAndVideo',
        params: {
          shortcutKey: ShortcutStartMap.GlobalAudioVideoPrev,
          inside: true,
        },
      },
      {
        type: SettingMenuType.BuiltinShortcutInlineApp,
        name: '全局音视频播放/暂停',
        desc: '开启时,可使用全局快捷键进行系统级音视频播放/暂停',
        icon: 'imageAndVideo',
        params: {
          shortcutKey: ShortcutStartMap.GlobalAudioVideoToggle,
          inside: true,
        },
      },
      {
        type: SettingMenuType.BuiltinShortcutInlineApp,
        name: '全局音视频下一曲',
        desc: '开启时,可使用全局快捷键进行系统级音视频下一曲',
        icon: 'imageAndVideo',
        params: {
          shortcutKey: ShortcutStartMap.GlobalAudioVideoNext,
          inside: true,
        },
      },
    ],
  },
];
