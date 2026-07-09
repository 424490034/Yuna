import { z } from 'zod';
import { LogicFuncProps } from '../../../router';
import { DesktopVideoPlayList } from '../../../store/desktopWallpaper/desktopVideoPlayList';
import { DesktopVideoPlayToBindList } from '../../../types/desktopWallpaper/desktopVideoPlayList';
import { fieldVerify } from '../../../utils/fieldVerify';

export type VideoDesktopPlayListBindRequest = DesktopVideoPlayToBindList;

type VideoDesktopCreateProps = LogicFuncProps<
  void,
  VideoDesktopPlayListBindRequest
>;

// info 创建时字段校验
const fieldInsertBindToPlayList = z.object({
  listId: z.number(),
  wallpaperId: z.number(),
});

export default async function (requestData: VideoDesktopCreateProps) {
  const {
    requestBody: { body },
  } = requestData;

  const verifyData = fieldVerify<DesktopVideoPlayToBindList>(
    fieldInsertBindToPlayList,
    body,
  );

  await DesktopVideoPlayList.insertPlayToBindList(verifyData);

  return 'success';
}
