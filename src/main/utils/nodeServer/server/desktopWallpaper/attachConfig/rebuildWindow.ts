import { LogicFuncProps } from '../../../router';
import { closeWallpaper, openDesktopWindow } from '../../../../desktopWindow';
import { ElectronControlModel } from '../../../store/electron/control';
import { ElectronControlKey } from '../../../types/electron/control';
import {
  WallpaperRebuildWindowRequest,
  WallpaperRebuildWindowResponse,
} from '../../../types/desktopWallpaper/wallpaperAttachConfig';

type WallpaperRebuildWindowProps = LogicFuncProps<
  WallpaperRebuildWindowResponse,
  WallpaperRebuildWindowRequest
>;

// info 触发壁纸窗口重建 (detach + re-attach)
export default async function (
  _requestData: WallpaperRebuildWindowProps,
): Promise<WallpaperRebuildWindowResponse> {
  const isOpenVideoWallPaper = ElectronControlModel.query(
    ElectronControlKey.IsOpenVideoWallPaper,
  );

  if (!isOpenVideoWallPaper) {
    return { success: false, windowCount: 0 };
  }

  // info 关闭现有窗口 → 延迟重建 → 读取最新配置
  closeWallpaper(() => {
    setTimeout(() => {
      openDesktopWindow();
    }, 2000);
  });

  return { success: true, windowCount: 0 };
}
