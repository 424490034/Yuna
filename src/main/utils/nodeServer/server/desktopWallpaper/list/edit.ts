import {
  VideoDesktopFields,
  VideoDesktopFormValues,
} from '../../../../../../renderer/src/features/videoDesktop/consts/videoDesktopFields';
import { LogicFuncProps } from '../../../router';
import { DesktopWallpaper } from '../../../store/desktopWallpaper';

export type VideoDesktopEditRequest = VideoDesktopFormValues & {
  id: number;
};

type VideoDesktopEditProps = LogicFuncProps<void, VideoDesktopEditRequest>;

export default async function (requestData: VideoDesktopEditProps) {
  const {
    requestBody: { body },
  } = requestData;

  await DesktopWallpaper.editWallpaper({
    ...body,
    tags: body?.[VideoDesktopFields.Tags]?.join(',') || '',
  });

  return 'success';
}
