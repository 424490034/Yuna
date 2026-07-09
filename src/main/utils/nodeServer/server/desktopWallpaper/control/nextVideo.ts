import { NextVideo } from '../../../../desktopWindow';
import { LogicFuncProps } from '../../../router';
import { ElectronControlModel } from '../../../store/electron/control';
import { ElectronControlKey } from '../../../types/electron/control';

export type DesktopWallpaperNextVideoRequest = {
  wallpaperWindowId?: string;
};

type DesktopWallpaperNextVideoProps = LogicFuncProps<
  string,
  DesktopWallpaperNextVideoRequest
>;

export default async function (requestData: DesktopWallpaperNextVideoProps) {
  const {
    requestBody: { body },
  } = requestData;

  const isOpenVideoWallPaper = ElectronControlModel.query(
    ElectronControlKey.IsOpenVideoWallPaper,
  );

  if (isOpenVideoWallPaper) {
    NextVideo(body.wallpaperWindowId);
    return 'success';
  }
  return {
    status: 'info',
    message: '需要启动乐享壁纸',
  };
}
