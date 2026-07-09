import {
  openDesktopWindow,
  AssignVideoPlay,
  VideoAssignedPlay,
} from '../../../../desktopWindow';
import { LogicFuncProps } from '../../../publicRouter';
import { DesktopWallpaper } from '../../../store/desktopWallpaper';
import { DesktopVideoPlayControl } from '../../../store/desktopWallpaper/desktopVideoPlayControl';
import { ElectronControlModel } from '../../../store/electron/control';
import { ElectronControlKey } from '../../../types/electron/control';

// info 播放/切换壁纸请求类型
export type DesktopWallpaperPublicPlayRequest = {
  // info 要播放的壁纸ID
  videoId: number;
  // info 指定显示器窗口ID 不传则切换所有窗口
  wallpaperWindowId?: string;
};

type DesktopWallpaperPublicPlayProps = LogicFuncProps<
  string,
  DesktopWallpaperPublicPlayRequest
>;

// info 播放/切换壁纸公共服务 支持指定显示器
export default async function (
  requestData: DesktopWallpaperPublicPlayProps,
): Promise<string> {
  const {
    requestBody: { body },
  } = requestData;

  const { videoId, wallpaperWindowId } = body;

  // info 查询壁纸详情
  const data = await DesktopWallpaper.detail(videoId);

  if (!data) {
    throw '该视频不存在视频库';
  }

  // info 检查是否开启桌面壁纸
  const isOpenVideoWallPaper = ElectronControlModel.query(
    ElectronControlKey.IsOpenVideoWallPaper,
  );

  // info 查询播放控制器
  const control = await DesktopVideoPlayControl.query();

  if (wallpaperWindowId) {
    // info 指定显示器切换 - 走assignPlay逻辑
    if (!isOpenVideoWallPaper) {
      throw '需要启动乐享壁纸';
    }

    await DesktopVideoPlayControl.update({
      ...control,
      wallpaperAssignPlay: {
        ...(control.wallpaperAssignPlay || {}),
        [wallpaperWindowId]: { playId: data.id, playVideoPath: data.videoPath },
      },
    });

    await AssignVideoPlay(wallpaperWindowId, data);
  } else {
    // info 切换所有窗口 - 走playVideo逻辑
    if (!isOpenVideoWallPaper) {
      await DesktopVideoPlayControl.update({
        ...control,
        playId: data.id,
        playVideoPath: data.videoPath,
      });

      // info 打开壁纸窗口后为所有显示器统一设置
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
      // info 为所有显示器统一设置
      const assignMap: Record<
        string,
        { playId?: number; playVideoPath?: string }
      > = {};

      (control.wallpaperIds || []).forEach((id) => {
        assignMap[id] = { playId: data.id, playVideoPath: data.videoPath };
      });

      await DesktopVideoPlayControl.update({
        ...control,
        wallpaperAssignPlay: assignMap,
      });

      await VideoAssignedPlay(data);
    }
  }

  return 'success';
}
