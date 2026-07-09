import { screen } from 'electron';
import { LogicFuncProps } from '../../../publicRouter';
import {
  createLegacyWallpaperDisplayId,
  createWallpaperDisplayId,
} from '../../../../desktopWindow/wallpaperDisplayId';
import { DesktopVideoPlayControl } from '../../../store/desktopWallpaper/desktopVideoPlayControl';

// info 单个显示器数据类型
export type DisplayInfoItem = {
  // info 壁纸窗口通信ID
  wallpaperWindowId: string;
  // info 显示器索引
  displayId: number;
  // info 显示器标签
  displayLabel: string;
  // info 显示器边界信息
  bounds: { x: number; y: number; width: number; height: number };
  // info 缩放因子
  scaleFactor: number;
  // info 是否主显示器
  isPrimary: boolean;
  // info 该显示器当前播放的壁纸ID
  currentPlayId?: number;
  // info 该显示器当前播放的壁纸路径
  currentPlayPath?: string;
  // info 该显示器当前音量
  volume?: number;
};

// info 显示器数据查询响应类型
export type DesktopWallpaperDisplaysResponse = {
  // info 显示器列表
  displays: DisplayInfoItem[];
};

type DesktopWallpaperDisplaysProps = LogicFuncProps<
  DesktopWallpaperDisplaysResponse,
  void
>;

// info 获取壁纸窗口对应的显示器数据
export default async function (
  _requestData?: DesktopWallpaperDisplaysProps,
): Promise<DesktopWallpaperDisplaysResponse> {
  // info 获取系统所有显示器
  const allDisplays = screen.getAllDisplays();

  // info 查询播放控制器数据
  const control = await DesktopVideoPlayControl.query();

  // info 获取各显示器独立播放缓存
  const assignPlay = control.wallpaperAssignPlay || {};

  // info 获取各显示器独立音量
  const volumes = control.wallpaperVolumes || {};

  // info 组装显示器数据
  const displays: DisplayInfoItem[] = allDisplays.map((display, index) => {
    // info 匹配壁纸窗口ID
    const wallpaperWindowId = createWallpaperDisplayId(display);

    // info 兼容旧版本基于索引保存的显示器配置
    const legacyWallpaperWindowId = createLegacyWallpaperDisplayId(index);

    // info 获取该显示器的独立播放信息
    const assignInfo =
      assignPlay[wallpaperWindowId] || assignPlay[legacyWallpaperWindowId];

    // info 获取该显示器的独立音量
    const volume = volumes[wallpaperWindowId] ?? volumes[legacyWallpaperWindowId];

    return {
      wallpaperWindowId,
      displayId: index,
      displayLabel: index === 0 ? '主显示器' : `显示器 ${index + 1}`,
      bounds: {
        x: display.bounds.x,
        y: display.bounds.y,
        width: display.bounds.width,
        height: display.bounds.height,
      },
      scaleFactor: display.scaleFactor,
      isPrimary: index === 0,
      currentPlayId: assignInfo?.playId,
      currentPlayPath: assignInfo?.playVideoPath,
      volume,
    };
  });

  return { displays };
}
