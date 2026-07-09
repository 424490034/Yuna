import { IpcMainKey } from '../../../../../consts';
import {
  closeWallpaper,
  openDesktopWindow,
} from '../../../../desktopWindow';
import WindowClass from '../../../mainWindow';
import { ElectronControlModel } from '../../../store/electron/control';
import { ElectronControlKey } from '../../../types/electron/control';

// info 开启/关闭壁纸公共服务
export default async function (): Promise<string> {
  const mainWindow = WindowClass.mainWindow;

  // info 检查是否开启桌面壁纸
  const isOpenVideoWallPaper = ElectronControlModel.query(
    ElectronControlKey.IsOpenVideoWallPaper,
  );

  if (isOpenVideoWallPaper) {
    // info 关闭壁纸
    closeWallpaper(() => {
      mainWindow?.webContents.send(
        IpcMainKey.WallpaperPostToMainRefreshControl,
      );
    });
  } else {
    // info 开启壁纸
    openDesktopWindow();
  }

  return 'success';
}
