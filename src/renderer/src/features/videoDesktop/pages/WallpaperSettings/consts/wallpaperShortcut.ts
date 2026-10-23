import { ShortcutStartMap } from '../../../../../../../main/utils/nodeServer/types/desktopLnk/ShortcutStartMap';

// info 壁纸全局快捷键配置项类型
export type WallpaperShortcutItem = {
  // info 快捷键标识
  shortcutKey: ShortcutStartMap;
  // info 显示名称
  name: string;
  // info 功能描述
  desc: string;
};

// info 壁纸全局快捷键配置列表
export const WallpaperShortcutList: WallpaperShortcutItem[] = [
  {
    shortcutKey: ShortcutStartMap.WallpaperOpenOrClose,
    name: '开启/关闭',
    desc: '开启或关闭乐享壁纸',
  },
  {
    shortcutKey: ShortcutStartMap.WallpaperRunOrPause,
    name: '播放/暂停',
    desc: '播放或暂停乐享壁纸',
  },
  {
    shortcutKey: ShortcutStartMap.WallpaperLast,
    name: '上一个',
    desc: '切换到上一个乐享壁纸',
  },
  {
    shortcutKey: ShortcutStartMap.WallpaperNext,
    name: '下一个',
    desc: '切换到下一个乐享壁纸',
  },
  {
    shortcutKey: ShortcutStartMap.WallpaperBackPlays,
    name: '后退',
    desc: '乐享壁纸后退播放',
  },
  {
    shortcutKey: ShortcutStartMap.WallpaperFastForWordPlays,
    name: '快进',
    desc: '乐享壁纸快进播放',
  },
];
