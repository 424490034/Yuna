import { NextVideo } from '../../../../desktopWindow';
import { LogicFuncProps, InfoResponse } from '../../../publicRouter';
import { ElectronControlModel } from '../../../store/electron/control';
import { ElectronControlKey } from '../../../types/electron/control';

// info 下一个壁纸请求类型
export type DesktopWallpaperPublicNextRequest = {
  // info 指定显示器窗口ID 不传则切换所有窗口
  wallpaperWindowId?: string;
};

type DesktopWallpaperPublicNextProps = LogicFuncProps<
  string | InfoResponse,
  DesktopWallpaperPublicNextRequest
>;

// info 下一个壁纸公共服务
export default async function (
  requestData: DesktopWallpaperPublicNextProps,
): Promise<string | InfoResponse> {
  const {
    requestBody: { body },
  } = requestData;

  // info 检查是否开启桌面壁纸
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
