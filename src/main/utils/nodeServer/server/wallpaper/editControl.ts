import { DesktopPlayKeys } from '../../../../../renderer/src/features/videoDesktop/consts/desktopPlay';
import { IpcMainKey } from '../../../../consts';
import { LogicFuncProps } from '../../router';
import { DesktopWallpaper } from '../../store/desktopWallpaper';
import { DesktopVideoPlayControl } from '../../store/desktopWallpaper/desktopVideoPlayControl';

export type WallpaperEditControlRequest = {
  playId?: number;
  playStatus?: DesktopPlayKeys;
  wallpaperId?: string;
};

type WallpaperEditControlProps = LogicFuncProps<
  void,
  WallpaperEditControlRequest
>;

// info 查询
export default async (requestData: WallpaperEditControlProps) => {
  const {
    requestBody: { body },
    mainWindow,
  } = requestData;

  const control = await DesktopVideoPlayControl.query();

  const { playId, playStatus, wallpaperId } = body;

  if (typeof playId === 'number') {
    const data = await DesktopWallpaper.detail(playId);

    if (wallpaperId) {
      DesktopVideoPlayControl.update({
        ...control,
        wallpaperAssignPlay: {
          ...(control.wallpaperAssignPlay || {}),
          [wallpaperId]: {
            playId: data?.id,
            playVideoPath: data?.videoPath,
          },
        },
        playStatus: DesktopPlayKeys.Pause,
      });
    } else {
      DesktopVideoPlayControl.update({
        ...control,
        playId: data?.id || undefined,
        playVideoPath: data?.videoPath || undefined,
        playStatus: DesktopPlayKeys.Pause,
      });
    }

    // info 通知主窗口-乐享壁纸刷新控制项
    if (data) {
      mainWindow.webContents.send(IpcMainKey.WallpaperPostToMainRefreshControl);
    }

    return {
      data,
    };
  } else if (playStatus) {
    DesktopVideoPlayControl.update({
      ...control,
      playStatus,
    });

    // info 通知主窗口-乐享壁纸刷新控制项
    mainWindow.webContents.send(IpcMainKey.WallpaperPostToMainRefreshControl);
  }
  return 'success';
};
