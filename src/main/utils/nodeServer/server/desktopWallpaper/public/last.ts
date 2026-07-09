import { LastVideo } from '../../../../desktopWindow';
import { LogicFuncProps, InfoResponse } from '../../../publicRouter';
import { ElectronControlModel } from '../../../store/electron/control';
import { ElectronControlKey } from '../../../types/electron/control';

// info 上一个壁纸请求类型
export type DesktopWallpaperPublicLastRequest = {
  // info 指定显示器窗口ID 不传则切换所有窗口
  wallpaperWindowId?: string;
};

type DesktopWallpaperPublicLastProps = LogicFuncProps<
  string | InfoResponse,
  DesktopWallpaperPublicLastRequest
>;

// info 上一个壁纸公共服务
export default async function (
  requestData: DesktopWallpaperPublicLastProps,
): Promise<string | InfoResponse> {
  const {
    requestBody: { body },
  } = requestData;

  // info 检查是否开启桌面壁纸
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
