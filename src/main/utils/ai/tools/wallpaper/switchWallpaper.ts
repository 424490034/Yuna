import * as z from 'zod';
import type { AnyAgentTool } from '../_shared/toolTypes';
import { DesktopWallpaper } from '../../../nodeServer/store/desktopWallpaper';
import { DesktopVideoPlayControl } from '../../../nodeServer/store/desktopWallpaper/desktopVideoPlayControl';
import { ElectronControlModel } from '../../../nodeServer/store/electron/control';
import { ElectronControlKey } from '../../../nodeServer/types/electron/control';
import { openDesktopWindow, VideoAssignedPlay } from '../../../desktopWindow';

/** switchWallpaper 工具参数类型 */
type SwitchWallpaperParams = {
  /** 要切换到的壁纸视频 ID */
  videoId: number;
};

/** 工具参数定义 */
const parameters = z.object({
  videoId: z.number().describe('要切换到的壁纸视频 ID'),
});

/**
 * 将桌面壁纸切换为指定的壁纸工具
 * 根据壁纸窗口状态决定初始化或更新播放配置
 */
export const switchWallpaper: AnyAgentTool<SwitchWallpaperParams> = {
  name: 'switchWallpaper',
  description: '将桌面壁纸切换为指定的壁纸。',
  parameters,
  execute: async (params) => {
    const { videoId } = params;

    try {
      const data = await DesktopWallpaper.detail(videoId);
      const control = await DesktopVideoPlayControl.query();

      if (!data) {
        return 'Video not found in wallpaper library.';
      }

      // 检查桌面壁纸窗口是否已打开
      const isOpenVideoWallPaper = ElectronControlModel.query(
        ElectronControlKey.IsOpenVideoWallPaper,
      );

      if (!isOpenVideoWallPaper) {
        await DesktopVideoPlayControl.update({
          ...control,
          playId: data.id,
          playVideoPath: data.videoPath,
          wallpaperPlayerListPattern: 'initPlayer',
        });

        // 打开窗口并更新所有屏幕的分配配置
        await openDesktopWindow();
        const newControl = await DesktopVideoPlayControl.query();
        const assignMap: Record<
          string,
          { playId?: number; playVideoPath?: string }
        > = {};
        (newControl.wallpaperIds || []).forEach((id) => {
          assignMap[id] = { playId: data.id, playVideoPath: data.videoPath };
        });
        await DesktopVideoPlayControl.update({
          ...newControl,
          wallpaperAssignPlay: assignMap,
        });
      } else {
        await DesktopVideoPlayControl.update({
          ...control,
          wallpaperPlayerListPattern: 'initPlayer',
        });
        const newControl = await DesktopVideoPlayControl.query();
        // 更新所有屏幕的分配配置
        const assignMap: Record<
          string,
          { playId?: number; playVideoPath?: string }
        > = {};
        (newControl.wallpaperIds || []).forEach((id) => {
          assignMap[id] = { playId: data.id, playVideoPath: data.videoPath };
        });
        await DesktopVideoPlayControl.update({
          ...newControl,
          wallpaperAssignPlay: assignMap,
        });
        await VideoAssignedPlay(data);
      }

      return 'Wallpaper switched successfully.';
    } catch (error) {
      if (error instanceof Error) {
        return `Error switching wallpaper: ${error.message}`;
      }

      return `Error switching wallpaper: ${String(error)}`;
    }
  },
};
