import { checkoutPlayerList } from '../../../../desktopWindow';
import { InfoResponse, LogicFuncProps } from '../../../router';
import { DesktopVideoPlayControl } from '../../../store/desktopWallpaper/desktopVideoPlayControl';
import { ElectronControlModel } from '../../../store/electron/control';
import { DesktopVideoPlayControlType } from '../../../types/desktopWallpaper/desktopVideoPlayControl';
import { ElectronControlKey } from '../../../types/electron/control';

export type DesktopPlayControlEditPlayerListRequest = {
  wallpaperPlayerListPattern: 'initPlayer' | number;
  playId?: number;
};
export type DesktopPlayControlEditPlayerListResponse =
  | DesktopVideoPlayControlType
  | InfoResponse;

type DesktopPlayControlEditPlayerListProps = LogicFuncProps<
  DesktopPlayControlEditPlayerListResponse,
  DesktopPlayControlEditPlayerListRequest
>;

export default async function (
  requestData: DesktopPlayControlEditPlayerListProps,
): Promise<DesktopPlayControlEditPlayerListResponse> {
  const {
    requestBody: { body },
  } = requestData;

  const isOpenVideoWallPaper = ElectronControlModel.query(
    ElectronControlKey.IsOpenVideoWallPaper,
  );

  const control = await DesktopVideoPlayControl.query();

  if (
    control.wallpaperPlayerListPattern === body.wallpaperPlayerListPattern &&
    !body.playId
  ) {
    return {
      status: 'info',
      message: '已经为当前播放合辑',
    };
  }

  const newControl = {
    ...control,
    wallpaperPlayerListPattern: body.wallpaperPlayerListPattern,
  };

  await DesktopVideoPlayControl.update(newControl);

  if (isOpenVideoWallPaper) {
    checkoutPlayerList(body.playId);
  }

  return await DesktopVideoPlayControl.query();
}
