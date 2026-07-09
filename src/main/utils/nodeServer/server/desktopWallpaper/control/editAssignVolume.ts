import { AssignVideoMuted } from '../../../../desktopWindow';
import { LogicFuncProps } from '../../../router';
import { DesktopVideoPlayControl } from '../../../store/desktopWallpaper/desktopVideoPlayControl';
import { ElectronControlModel } from '../../../store/electron/control';
import { ElectronControlKey } from '../../../types/electron/control';

export type DesktopEditVolumeRequest = {
  wallpaperWindowId: string;
  volume: number;
};

type DesktopPlayVideoProps = LogicFuncProps<void, DesktopEditVolumeRequest>;

function getMaxValue(obj: Record<string, number>) {
  if (Object.keys(obj).length === 0) {
    return 0; // 如果对象为空，则返回 0
  }
  return Math.max(...Object.values(obj));
}

export default async function (requestData: DesktopPlayVideoProps) {
  const {
    requestBody: { body },
  } = requestData;

  const isOpenVideoWallPaper = ElectronControlModel.query(
    ElectronControlKey.IsOpenVideoWallPaper,
  );

  if (!isOpenVideoWallPaper) {
    return {
      status: 'info',
      message: '需要启动乐享壁纸',
    };
  }

  const { volume, wallpaperWindowId } = body;

  const control = await DesktopVideoPlayControl.query();

  const wallpaperVolumes = control?.wallpaperVolumes || {};

  const volumeConfig = {
    ...wallpaperVolumes,
    [wallpaperWindowId]: volume,
  };

  await DesktopVideoPlayControl.update({
    wallpaperVolumes: volumeConfig,
    playVolume: getMaxValue(volumeConfig),
  });

  AssignVideoMuted(wallpaperWindowId, volume);

  return 'success';
}
