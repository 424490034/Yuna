import { LogicFuncProps } from '../../../publicRouter';
import { DesktopVideoPlayControl } from '../../../store/desktopWallpaper/desktopVideoPlayControl';
import { ElectronControlModel } from '../../../store/electron/control';
import { ElectronControlKey } from '../../../types/electron/control';

// info 壁纸状态查询响应类型
export type DesktopWallpaperStatusResponse = {
  // info 是否已开启壁纸
  isOpen: boolean;
  // info 当前播放的壁纸ID
  currentPlayId?: number;
  // info 当前播放的壁纸路径
  currentPlayPath?: string;
  // info 当前显示器数量
  displayCount: number;
};

type DesktopWallpaperStatusProps = LogicFuncProps<
  DesktopWallpaperStatusResponse,
  void
>;

// info 检查是否开启桌面壁纸
export default async function (
  _requestData?: DesktopWallpaperStatusProps,
): Promise<DesktopWallpaperStatusResponse> {
  // info 查询壁纸开关状态
  const isOpenVideoWallPaper = ElectronControlModel.query(
    ElectronControlKey.IsOpenVideoWallPaper,
  );

  // info 查询播放控制器数据
  const control = await DesktopVideoPlayControl.query();

  return {
    isOpen: !!isOpenVideoWallPaper,
    currentPlayId: control.playId,
    currentPlayPath: control.playVideoPath,
    displayCount: control.wallpaperIds?.length || 0,
  };
}
