import { screen } from 'electron';
import { LogicFuncProps } from '../../../router';
import { DesktopWallpaper } from '../../../store/desktopWallpaper';
import { DesktopVideoPlayControl } from '../../../store/desktopWallpaper/desktopVideoPlayControl';
import {
  WallpaperWindowsQueryResponse,
  WallpaperWindowItem,
} from '../../../types/desktopWallpaper/wallpaperWindow';
import {
  createLegacyWallpaperDisplayId,
  createWallpaperDisplayId,
} from '../../../../desktopWindow/wallpaperDisplayId';

type WallpaperWindowsQueryProps = LogicFuncProps<
  WallpaperWindowsQueryResponse,
  void
>;

// info 无壁纸展示时的占位文案
const EMPTY_WALLPAPER_NAME = '-';

// info 查询壁纸窗口列表
export default async function (
  _requestData?: WallpaperWindowsQueryProps,
): Promise<WallpaperWindowsQueryResponse> {
  // info 获取系统所有显示器
  const allDisplays = screen.getAllDisplays();

  // info 查询播放控制器数据
  const control = await DesktopVideoPlayControl.query();

  // info 各显示器独立播放缓存
  const assignPlay = control.wallpaperAssignPlay || {};

  // info 逐个显示器组装壁纸窗口信息
  const windows: WallpaperWindowItem[] = [];

  for (const [index, display] of allDisplays.entries()) {
    // info 壁纸窗口通信ID
    const wallpaperWindowId = createWallpaperDisplayId(display);

    // info 兼容旧版本基于索引保存的显示器配置
    const legacyWallpaperWindowId = createLegacyWallpaperDisplayId(index);

    // info 该显示器的独立播放信息
    const assignInfo =
      assignPlay[wallpaperWindowId] || assignPlay[legacyWallpaperWindowId];

    // info 当前展示的壁纸名称
    let wallpaperName = EMPTY_WALLPAPER_NAME;

    if (assignInfo?.playId) {
      const detail = await DesktopWallpaper.detail(assignInfo.playId);
      wallpaperName = detail?.name || EMPTY_WALLPAPER_NAME;
    }

    windows.push({
      wallpaperWindowId,
      index: index + 1,
      resolution: `${display.bounds.width}x${display.bounds.height}`,
      wallpaperName,
    });
  }

  return { windows };
}
