import { AssignVideoPlay } from '../../../../desktopWindow';
import { LogicFuncProps } from '../../../router';
import { DesktopWallpaper } from '../../../store/desktopWallpaper';
import { DesktopVideoPlayControl } from '../../../store/desktopWallpaper/desktopVideoPlayControl';
import { ElectronControlModel } from '../../../store/electron/control';
import { ElectronControlKey } from '../../../types/electron/control';
import { DesktopPlayPattern } from '../../../../../../renderer/src/features/videoDesktop/consts/desktopPlayPattern';

export type DesktopAssignPlayRequest = {
  wallpaperWindowId: string;
  videoId: number;
  wallpaperPlayerListPattern?: number;
};

type DesktopAssignPlayProps = LogicFuncProps<void, DesktopAssignPlayRequest>;

export default async function (requestData: DesktopAssignPlayProps) {
  const {
    requestBody: { body },
  } = requestData;

  const {
    wallpaperWindowId,
    videoId,
    wallpaperPlayerListPattern = 'initPlayer',
  } = body;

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
    throw '需要启动乐享壁纸';
  }

  await DesktopVideoPlayControl.update({
    ...control,
    playPattern: DesktopPlayPattern.SingleCycle,
    wallpaperAssignPlay: {
      ...(control.wallpaperAssignPlay || {}),
      [wallpaperWindowId]: { playId: data.id, playVideoPath: data.videoPath },
    },
    wallpaperPlayerListPattern: wallpaperPlayerListPattern,
  });
  await AssignVideoPlay(wallpaperWindowId, data);

  return 'success';
}
