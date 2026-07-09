import { IpcMainKey } from '../../../../../consts';
import { closeWallpaper, openDesktopWindow } from '../../../../desktopWindow';
import WindowClass from '../../../mainWindow';
import { ElectronControlModel } from '../../../store/electron/control';
import { ElectronControlKey } from '../../../types/electron/control';

export default async function () {
  const mainWindow = WindowClass.mainWindow;

  const isOpenVideoWallPaper = ElectronControlModel.query(
    ElectronControlKey.IsOpenVideoWallPaper
  );
  if (isOpenVideoWallPaper) {
    closeWallpaper(() => {
      mainWindow?.webContents.send(
        IpcMainKey.WallpaperPostToMainRefreshControl
      );
    });
  } else {
    openDesktopWindow();
  }
}
