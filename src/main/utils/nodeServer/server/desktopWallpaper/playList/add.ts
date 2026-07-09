import { z } from 'zod';
import { LogicFuncProps } from '../../../router';
import { DesktopVideoPlayList } from '../../../store/desktopWallpaper/desktopVideoPlayList';
import { fieldVerify } from '../../../utils/fieldVerify';
import { DesktopVideoPlayListInsert } from '../../../types/desktopWallpaper/desktopVideoPlayList';

export type VideoDesktopPlayListAddRequest = DesktopVideoPlayListInsert;

type VideoDesktopCreateProps = LogicFuncProps<
  void,
  VideoDesktopPlayListAddRequest
>;

// info 创建时字段校验
const fieldInsertPlayList = z.object({
  name: z.string(),
  sort: z.number().optional(),
});

export default async function (requestData: VideoDesktopCreateProps) {
  const {
    requestBody: { body },
  } = requestData;

  const verifyData = fieldVerify<VideoDesktopPlayListAddRequest>(
    fieldInsertPlayList,
    body,
  );

  await DesktopVideoPlayList.insertPlayList(verifyData);

  return 'success';
}
