import { LogicFuncProps } from '../../../router';
import { DesktopWallpaper } from '../../../store/desktopWallpaper';
import { DesktopWallpaperModel } from '../../../types/desktopWallpaper';

export type VideoDesktopDetailRequest = {
  id: number;
};

type VideoDesktopDetailProps = LogicFuncProps<
  DesktopWallpaperModel,
  VideoDesktopDetailRequest
>;

export default async function (
  requestData: VideoDesktopDetailProps,
): Promise<DesktopWallpaperModel> {
  const {
    requestBody: { body },
  } = requestData;

  const { id } = body;

  return (await DesktopWallpaper.detail(id)) as DesktopWallpaperModel;
}
