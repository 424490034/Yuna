import { AssignVideoMuted, VideoMuted } from '../../../../desktopWindow';
import { LogicFuncProps, InfoResponse } from '../../../publicRouter';
import { DesktopVideoPlayControl } from '../../../store/desktopWallpaper/desktopVideoPlayControl';
import { ElectronControlModel } from '../../../store/electron/control';
import { ElectronControlKey } from '../../../types/electron/control';

// info 调整音量请求类型
export type DesktopWallpaperPublicVolumeRequest = {
  // info 音量值 0-100
  volume: number;
  // info 指定显示器窗口ID 不传则调整全局音量
  wallpaperWindowId?: string;
};

type DesktopWallpaperPublicVolumeProps = LogicFuncProps<
  string | InfoResponse,
  DesktopWallpaperPublicVolumeRequest
>;

// info 获取对象中最大值
function getMaxValue(obj: Record<string, number>): number {
  if (Object.keys(obj).length === 0) {
    return 0;
  }
  return Math.max(...Object.values(obj));
}

// info 调整音量公共服务 支持指定显示器
export default async function (
  requestData: DesktopWallpaperPublicVolumeProps,
): Promise<string | InfoResponse> {
  const {
    requestBody: { body },
  } = requestData;

  // info 检查是否开启桌面壁纸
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

  // info 查询播放控制器
  const control = await DesktopVideoPlayControl.query();
  const wallpaperVolumes = control?.wallpaperVolumes || {};

  if (wallpaperWindowId) {
    // info 指定显示器音量调整
    const volumeConfig = {
      ...wallpaperVolumes,
      [wallpaperWindowId]: volume,
    };

    await DesktopVideoPlayControl.update({
      wallpaperVolumes: volumeConfig,
      playVolume: getMaxValue(volumeConfig),
    });

    AssignVideoMuted(wallpaperWindowId, volume);
  } else {
    // info 全局音量调整
    await DesktopVideoPlayControl.update({
      ...control,
      playVolume: volume,
    });

    VideoMuted();

    // info 多显示器时同步更新各显示器音量
    if (control.wallpaperIds && control.wallpaperIds.length > 1) {
      const cloneControl = {
        ...control,
        wallpaperVolumes: control.wallpaperVolumes || {},
      };

      control.wallpaperIds.forEach((item) => {
        if (
          cloneControl.wallpaperVolumes[item] &&
          cloneControl.wallpaperVolumes[item] !== 0
        ) {
          cloneControl.wallpaperVolumes[item] = volume;
          if (isOpenVideoWallPaper) {
            AssignVideoMuted(item, volume);
          }
        }
      });

      DesktopVideoPlayControl.update(cloneControl);
    }
  }

  return 'success';
}
