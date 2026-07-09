import { LogicFuncProps } from '../../../router';
import { DesktopWallpaper } from '../../../store/desktopWallpaper';
import { DesktopWallpaperModel } from '../../../types/desktopWallpaper';

export type VideoDesktopCreateRequest = Omit<DesktopWallpaperModel, 'id'>;

type VideoDesktopCreateProps = LogicFuncProps<void, VideoDesktopCreateRequest>;

export default async function (requestData: VideoDesktopCreateProps) {
  const {
    requestBody: { body },
  } = requestData;

  await DesktopWallpaper.addWallpaper(body);

  return 'success';
}
