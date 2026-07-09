import { z } from 'zod';
import { LogicFuncProps } from '../../../router';
import { DesktopVideoPlayList } from '../../../store/desktopWallpaper/desktopVideoPlayList';
import { fieldVerify } from '../../../utils/fieldVerify';

export type VideoDesktopPlayListDelRequest = {
  id: number;
};

type VideoDesktopCreateProps = LogicFuncProps<
  void,
  VideoDesktopPlayListDelRequest
>;

const delField = z.object({
  id: z.number(),
});

export default async function (requestData: VideoDesktopCreateProps) {
  const {
    requestBody: { body },
  } = requestData;

  const verifyData = fieldVerify<VideoDesktopPlayListDelRequest>(
    delField,
    body,
  );

  await DesktopVideoPlayList.delPlayList(verifyData.id);

  return 'success';
}
