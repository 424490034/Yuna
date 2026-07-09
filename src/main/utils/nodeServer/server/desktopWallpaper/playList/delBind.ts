import { z } from 'zod';
import { LogicFuncProps } from '../../../router';
import { DesktopVideoPlayList } from '../../../store/desktopWallpaper/desktopVideoPlayList';
import { DesktopVideoPlayToBindList } from '../../../types/desktopWallpaper/desktopVideoPlayList';
import { fieldVerify } from '../../../utils/fieldVerify';

export type VideoDesktopPlayListDelBindRequest = DesktopVideoPlayToBindList;

type VideoDesktopCreateProps = LogicFuncProps<
  void,
  VideoDesktopPlayListDelBindRequest
>;

const delField = z.object({
  listId: z.number(),
  wallpaperId: z.number(),
});

export default async function (requestData: VideoDesktopCreateProps) {
  const {
    requestBody: { body },
  } = requestData;

  const verifyData = fieldVerify<VideoDesktopPlayListDelBindRequest>(
    delField,
    body,
  );

  await DesktopVideoPlayList.delPlayToBindList(
    verifyData.listId,
    verifyData.wallpaperId,
  );

  return 'success';
}
