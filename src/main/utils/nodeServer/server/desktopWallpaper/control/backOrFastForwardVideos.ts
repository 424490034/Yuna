import { WallpaperTypeKeys } from '../../../../../../renderer/src/features/videoDesktop/consts/wallpaperType';
import { backVideoPlayer } from '../../../../desktopWindow';
import { LogicFuncProps } from '../../../router';
import { DesktopWallpaper } from '../../../store/desktopWallpaper';
import { DesktopVideoPlayControl } from '../../../store/desktopWallpaper/desktopVideoPlayControl';
import { ElectronControlModel } from '../../../store/electron/control';
import { ElectronControlKey } from '../../../types/electron/control';

export type DesktopVideoNextOrBackRequest = {
  type: 'next' | 'back';
};

type DesktopVideoNextOrBackProps = LogicFuncProps<
  void,
  DesktopVideoNextOrBackRequest
>;

export default async function (requestData: DesktopVideoNextOrBackProps) {
  const {
    requestBody: { body },
  } = requestData;
  const control = await DesktopVideoPlayControl.query();

  if (control.playId === undefined) {
    throw '暂无正在播放的视频';
  }

  const wallpaperDetail = await DesktopWallpaper.detail(control.playId);

  if (!wallpaperDetail) {
    throw '未查询到当前壁纸详情';
  }

  if (wallpaperDetail.wallpaperType !== WallpaperTypeKeys.Video) {
    throw '暂时仅支持视频壁纸快进/后退';
  }

  const isOpenVideoWallPaper = ElectronControlModel.query(
    ElectronControlKey.IsOpenVideoWallPaper,
  );

  if (isOpenVideoWallPaper) {
    backVideoPlayer(body.type);
    return 'success';
  } else {
    return {
      status: 'info',
      message: '需要启动乐享壁纸',
    };
  }
}
