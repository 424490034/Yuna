import {
  AssignVideoMuted,
  VideoMuted,
  VideoPlayOrPause,
} from '../../../../desktopWindow';
import { InfoResponse, LogicFuncProps } from '../../../router';
import { DesktopVideoPlayControl } from '../../../store/desktopWallpaper/desktopVideoPlayControl';
import { ElectronControlModel } from '../../../store/electron/control';
import { DesktopVideoPlayControlType } from '../../../types/desktopWallpaper/desktopVideoPlayControl';
import { ElectronControlKey } from '../../../types/electron/control';

export type DesktopPlayControlEditRequest =
  Partial<DesktopVideoPlayControlType>;
export type DesktopPlayControlEditResponse = DesktopVideoPlayControlType &
  InfoResponse;

type DesktopPlayControlEditProps = LogicFuncProps<
  DesktopPlayControlEditResponse,
  DesktopPlayControlEditRequest
>;

export default async function (
  requestData: DesktopPlayControlEditProps,
): Promise<DesktopPlayControlEditResponse> {
  const {
    requestBody: { body },
  } = requestData;

  const isOpenVideoWallPaper = ElectronControlModel.query(
    ElectronControlKey.IsOpenVideoWallPaper,
  );

  const control = await DesktopVideoPlayControl.query();

  const newControl = {
    ...control,
    ...body,
  } as DesktopPlayControlEditRequest;

  await DesktopVideoPlayControl.update(newControl);

  if (body.playStatus !== undefined && isOpenVideoWallPaper) {
    VideoPlayOrPause(body.playStatus);
  }

  // info 涉及音量调整 - 需要通知壁纸窗口 - 这里音量为全局音量调整
  if (body.playVolume !== undefined) VideoMuted();

  if (body.playVolume !== undefined) {
    const cloneControl = {
      ...newControl,
      wallpaperVolumes: newControl?.wallpaperVolumes ?? {},
    };
    // info 判断当前是否处于多显示器
    if (newControl.wallpaperIds && newControl.wallpaperIds.length > 1) {
      newControl.wallpaperIds.map((item) => {
        if (
          newControl?.wallpaperVolumes?.[item] &&
          newControl?.wallpaperVolumes?.[item] !== 0
        ) {
          const volume = newControl.playVolume;
          cloneControl.wallpaperVolumes[item] = volume as number;

          if (isOpenVideoWallPaper) AssignVideoMuted(item, volume as number);
        }
      });
    } else {
      if (isOpenVideoWallPaper) VideoMuted();
    }
    DesktopVideoPlayControl.update(cloneControl);
  }

  return await DesktopVideoPlayControl.query();
}
