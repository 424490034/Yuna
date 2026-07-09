import { LogicFuncProps } from '../../../publicRouter';
import { DesktopVideoPlayControl } from '../../../store/desktopWallpaper/desktopVideoPlayControl';
import { DesktopVideoPlayControlType } from '../../../types/desktopWallpaper/desktopVideoPlayControl';

// info 查询播放控制器响应类型
export type DesktopWallpaperPublicControlQueryResponse =
  DesktopVideoPlayControlType;

type DesktopWallpaperPublicControlQueryProps = LogicFuncProps<
  DesktopWallpaperPublicControlQueryResponse,
  void
>;

// info 查询播放控制器公共服务
export default async function (
  _requestData?: DesktopWallpaperPublicControlQueryProps,
): Promise<DesktopWallpaperPublicControlQueryResponse> {
  const control = await DesktopVideoPlayControl.query();

  return control;
}
