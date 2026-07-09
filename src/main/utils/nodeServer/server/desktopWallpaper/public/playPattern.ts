import { checkoutPlayerList } from '../../../../desktopWindow';
import { LogicFuncProps, InfoResponse } from '../../../publicRouter';
import { DesktopVideoPlayControl } from '../../../store/desktopWallpaper/desktopVideoPlayControl';
import { DesktopVideoPlayControlType } from '../../../types/desktopWallpaper/desktopVideoPlayControl';
import { ElectronControlModel } from '../../../store/electron/control';
import { ElectronControlKey } from '../../../types/electron/control';

// info 切换播放模式请求类型
export type DesktopWallpaperPublicPlayPatternRequest = {
  // info 播放列表模式 initPlayer(全部壁纸) 或 合辑ID
  wallpaperPlayerListPattern: 'initPlayer' | number;
  // info 可选 指定播放的壁纸ID
  playId?: number;
};

// info 切换播放模式响应类型
export type DesktopWallpaperPublicPlayPatternResponse =
  | DesktopVideoPlayControlType
  | InfoResponse;

type DesktopWallpaperPublicPlayPatternProps = LogicFuncProps<
  DesktopWallpaperPublicPlayPatternResponse,
  DesktopWallpaperPublicPlayPatternRequest
>;

// info 切换播放模式公共服务
export default async function (
  requestData: DesktopWallpaperPublicPlayPatternProps,
): Promise<DesktopWallpaperPublicPlayPatternResponse> {
  const {
    requestBody: { body },
  } = requestData;

  // info 检查是否开启桌面壁纸
  const isOpenVideoWallPaper = ElectronControlModel.query(
    ElectronControlKey.IsOpenVideoWallPaper,
  );

  // info 查询播放控制器
  const control = await DesktopVideoPlayControl.query();

  // info 判断是否已经是当前播放合辑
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
