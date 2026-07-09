import { LastVideo } from '../../../../desktopWindow';
import { LogicFuncProps } from '../../../router';
import { ElectronControlModel } from '../../../store/electron/control';
import { ElectronControlKey } from '../../../types/electron/control';

export type DesktopWallpaperLastVideoRequest = {
  wallpaperWindowId?: string;
};

type DesktopWallpaperLastVideoProps = LogicFuncProps<
  void,
  DesktopWallpaperLastVideoRequest
>;

export default async function (requestData: DesktopWallpaperLastVideoProps) {
  const {
    requestBody: { body },
  } = requestData;

  const isOpenVideoWallPaper = ElectronControlModel.query(
    ElectronControlKey.IsOpenVideoWallPaper,
  );

  if (isOpenVideoWallPaper) {
    LastVideo(body.wallpaperWindowId);
    return 'success';
  }
  return {
    status: 'info',
    message: '需要启动乐享壁纸',
  };
}
