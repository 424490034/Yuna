import { LogicFuncProps } from '../../../router';
import { DesktopWallpaper } from '../../../store/desktopWallpaper';

export type VideoDesktopDelRequest = {
  id: number;
};

type VideoDesktopDelProps = LogicFuncProps<void, VideoDesktopDelRequest>;

export default async function (requestData: VideoDesktopDelProps) {
  const {
    requestBody: { body },
  } = requestData;

  const { id } = body;

  await DesktopWallpaper.delWallpaper(id);

  return 'success';
}
