import {
  openDesktopWindow,
  VideoAssignedPlay,
} from '../../../../desktopWindow';
import { LogicFuncProps } from '../../../router';
import { DesktopWallpaper } from '../../../store/desktopWallpaper';
import { DesktopVideoPlayControl } from '../../../store/desktopWallpaper/desktopVideoPlayControl';
import { ElectronControlModel } from '../../../store/electron/control';
import { ElectronControlKey } from '../../../types/electron/control';

export type DesktopPlayVideoRequest = {
  videoId: number;
  wallpaperPlayerListPattern?: 'initPlayer' | number;
};

type DesktopPlayVideoProps = LogicFuncProps<void, DesktopPlayVideoRequest>;

export default async function (requestData: DesktopPlayVideoProps) {
  const {
    requestBody: { body },
  } = requestData;

  const { videoId, wallpaperPlayerListPattern = 'initPlayer' } = body;

  const data = await DesktopWallpaper.detail(videoId);
  const control = await DesktopVideoPlayControl.query();

  if (!data) {
    throw '该视频不存在视频库';
  }

  // info 检查是否默认开启桌面窗口
  const isOpenVideoWallPaper = ElectronControlModel.query(
    ElectronControlKey.IsOpenVideoWallPaper,
  );

  if (!isOpenVideoWallPaper) {
    await DesktopVideoPlayControl.update({
      ...control,
      playId: data.id,
      playVideoPath: data.videoPath,
      wallpaperPlayerListPattern,
    });

    // info 打开窗口后为所有显示器统一设置新增缓存字段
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
      wallpaperPlayerListPattern,
    });
    const newControl = await DesktopVideoPlayControl.query();
    // info 为所有显示器统一设置新增缓存字段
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

  return 'success';
}
