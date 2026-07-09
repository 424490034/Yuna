import { z } from 'zod';
import { LogicFuncProps } from '../../../router';
import { DesktopVideoPlayList } from '../../../store/desktopWallpaper/desktopVideoPlayList';
import { DesktopVideoPlayListInsert } from '../../../types/desktopWallpaper/desktopVideoPlayList';
import { fieldVerify } from '../../../utils/fieldVerify';

export type VideoDesktopPlayListEditRequest = {
  id: number;
} & Partial<DesktopVideoPlayListInsert>;

type VideoDesktopCreateProps = LogicFuncProps<
  void,
  VideoDesktopPlayListEditRequest
>;

const editField = z.object({
  id: z.number(),
  sort: z.number().optional(),
  name: z.string().optional(),
});

export default async function (requestData: VideoDesktopCreateProps) {
  const {
    requestBody: { body },
  } = requestData;

  const verifyData = fieldVerify<VideoDesktopPlayListEditRequest>(
    editField,
    body,
  );

  const { id, ...data } = verifyData;

  await DesktopVideoPlayList.adjustSortPlayList(id, data);

  return 'success';
}
