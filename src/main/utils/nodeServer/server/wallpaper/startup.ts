import { DesktopWallpaper } from '../../store/desktopWallpaper';
import { DesktopVideoPlayControl } from '../../store/desktopWallpaper/desktopVideoPlayControl';
import { DesktopVideoPlayList } from '../../store/desktopWallpaper/desktopVideoPlayList';
import { DesktopVideoPlayControlType } from '../../types/desktopWallpaper/desktopVideoPlayControl';
import { DesktopWallpaperModel } from '../../types/desktopWallpaper';
import { LogicFuncProps } from '../../router';

export type WallpaperStartupRequest = {
  // info 壁纸窗口唯一标识
  wallpaperId: string;
};

export type WallpaperStartupResponse = {
  // info 播放控制配置
  control: DesktopVideoPlayControlType;
  // info 启动时需要播放的壁纸
  wallpaper?: DesktopWallpaperModel;
};

type WallpaperStartupProps = LogicFuncProps<
  WallpaperStartupResponse,
  WallpaperStartupRequest
>;

// info 查询启动时首个壁纸
async function queryStartupWallpaper(
  control: DesktopVideoPlayControlType,
  wallpaperId: string,
): Promise<DesktopWallpaperModel | undefined> {
  const assignPlayId = control.wallpaperAssignPlay?.[wallpaperId]?.playId;
  const targetPlayId = assignPlayId ?? control.playId;

  if (typeof targetPlayId === 'number') {
    const detail = await DesktopWallpaper.detail(targetPlayId);
    if (detail) return detail;
  }

  if (
    control.wallpaperPlayerListPattern !== undefined &&
    control.wallpaperPlayerListPattern !== 'initPlayer'
  ) {
    const playList = await DesktopVideoPlayList.detail(
      control.wallpaperPlayerListPattern,
    );
    return playList?.wallpapers?.[0] as DesktopWallpaperModel | undefined;
  }

  const [topWallpaper] = await DesktopWallpaper.queryTop();
  return topWallpaper;
}

export default async function (
  requestData: WallpaperStartupProps,
): Promise<WallpaperStartupResponse> {
  const {
    requestBody: { body },
  } = requestData;

  const control = await DesktopVideoPlayControl.query();
  const wallpaper = await queryStartupWallpaper(control, body.wallpaperId);

  return {
    control,
    wallpaper,
  };
}
