/* eslint-disable no-console */

import { BrowserWindow, globalShortcut } from 'electron';
import {
  backVideoPlayer,
  closeWallpaper,
  initThumbarMenus,
  LastVideo,
  NextVideo,
  openDesktopWindow,
  VideoPlayOrPause,
} from '../desktopWindow';
import { ElectronControlModel } from '../nodeServer/store/electron/control';
import { ElectronControlKey } from '../nodeServer/types/electron/control';
import { ShortcutStartMap } from '../nodeServer/types/desktopLnk/ShortcutStartMap';
import { WallpaperAttachConfigStore } from '../nodeServer/store/desktopWallpaper/wallpaperAttachConfig';
import { IpcMainKey } from '../../consts';
import { isExistFolder } from '../node/utils';
import { DesktopAppShortcutList } from '../nodeServer/store/desktopLnk/shortcut';
import { openDesktopLnk } from '../desktopLnk';
import { refreshTrayRegister } from '../tray';
import { prod_main } from '../../config/config';

export type RegisterWindowProps = {
  shortcut: string;
  name: string | ShortcutStartMap;
  mainWindow: BrowserWindow;
  registerCallback: (id: number, status: number) => void;
  id?: number;
};

// info 读取快捷键生效的壁纸窗口范围(undefined 表示全部生效)
const getShortcutScope = (): string[] | undefined => {
  const config = WallpaperAttachConfigStore.query();

  // info 兼容旧数据: 未开启指定范围时视为全部生效
  if (!config || config.shortcutScopeAll !== false) {
    return undefined;
  }

  return config.shortcutScopeWindows ?? [];
};

export function registerWindowMinOrShow({
  mainWindow,
  shortcut,
  registerCallback,
  id,
}: RegisterWindowProps) {
  if (!shortcut) {
    return;
  }

  // info 窗口最小化和还原 - 仅当窗口非最小化时生效
  const minSuccess = globalShortcut.register(shortcut, () => {
    if (mainWindow.isVisible()) {
      mainWindow.hide();
    } else {
      mainWindow.setSize(prod_main.width, prod_main.height);

      mainWindow.show();
      setTimeout(() => {
        initThumbarMenus();
      }, 500);
    }
  });

  if (id) {
    registerCallback?.(id, +minSuccess);
  }
}

export function registerWallpaperOpenOrClose({
  mainWindow,
  shortcut,
  registerCallback,
  id,
}: RegisterWindowProps) {
  if (!shortcut) {
    return;
  }
  // info 乐享壁纸开启/关闭
  const wallpaperShortcut = globalShortcut.register(shortcut, () => {
    const isOpenVideoWallPaper = ElectronControlModel.query(
      ElectronControlKey.IsOpenVideoWallPaper,
    );
    if (isOpenVideoWallPaper) {
      closeWallpaper(() => {
        mainWindow.webContents.send(
          IpcMainKey.WallpaperPostToMainRefreshControl,
        );

        refreshTrayRegister();
      });
    } else {
      openDesktopWindow();
    }
  });

  if (id) {
    registerCallback?.(id, +wallpaperShortcut);
  }
}

export function registerWallpaperLastShortcut({
  shortcut,
  registerCallback,
  id,
}: RegisterWindowProps) {
  if (!shortcut) {
    return;
  }
  // info 乐享壁纸上一曲
  const wallpaperLastShortcut = globalShortcut.register(shortcut, () => {
    const isOpenVideoWallPaper = ElectronControlModel.query(
      ElectronControlKey.IsOpenVideoWallPaper,
    );
    if (isOpenVideoWallPaper) {
      LastVideo(getShortcutScope());
    }
  });

  if (id) {
    registerCallback?.(id, +wallpaperLastShortcut);
  }
}

export function registerWallpaperNextShortcut({
  shortcut,
  registerCallback,
  id,
}: RegisterWindowProps) {
  if (!shortcut) {
    return;
  }
  // info 乐享壁纸上一曲
  const wallpaperNextShortcut = globalShortcut.register(shortcut, () => {
    const isOpenVideoWallPaper = ElectronControlModel.query(
      ElectronControlKey.IsOpenVideoWallPaper,
    );
    if (isOpenVideoWallPaper) {
      NextVideo(getShortcutScope());
    }
  });

  if (id) {
    registerCallback?.(id, +wallpaperNextShortcut);
  }
}
// info 视频后退
export function registerWallpaperBackShortcut({
  shortcut,
  registerCallback,
  id,
}: RegisterWindowProps) {
  if (!shortcut) {
    return;
  }
  const wallpaperNextShortcut = globalShortcut.register(shortcut, () => {
    const isOpenVideoWallPaper = ElectronControlModel.query(
      ElectronControlKey.IsOpenVideoWallPaper,
    );
    if (isOpenVideoWallPaper) {
      backVideoPlayer('back', getShortcutScope());
    }
  });

  if (id) {
    registerCallback?.(id, +wallpaperNextShortcut);
  }
}

// info 视频快进
export function registerWallpaperForWardShortcut({
  shortcut,
  registerCallback,
  id,
}: RegisterWindowProps) {
  if (!shortcut) {
    return;
  }

  const wallpaperNextShortcut = globalShortcut.register(shortcut, () => {
    const isOpenVideoWallPaper = ElectronControlModel.query(
      ElectronControlKey.IsOpenVideoWallPaper,
    );
    if (isOpenVideoWallPaper) {
      backVideoPlayer('next', getShortcutScope());
    }
  });

  if (id) {
    registerCallback?.(id, +wallpaperNextShortcut);
  }
}
export function registerWallpaperPlayOrPauseShortcut({
  shortcut,
  registerCallback,
  id,
}: RegisterWindowProps) {
  // info 乐享壁纸播放or暂停
  const wallpaperPlatOrPauseShortcut = globalShortcut.register(shortcut, () => {
    const isOpenVideoWallPaper = ElectronControlModel.query(
      ElectronControlKey.IsOpenVideoWallPaper,
    );
    if (isOpenVideoWallPaper) {
      VideoPlayOrPause(undefined, getShortcutScope());
    }
  });

  if (id) {
    registerCallback?.(id, +wallpaperPlatOrPauseShortcut);
  }
}

// info 外部应用注册
export async function registerDesktopAppGlobalShortcut({
  shortcut,
  registerCallback,
  name,
  id,
}: RegisterWindowProps) {
  // info 检查快捷方式是否存在
  const isHave = await isExistFolder(name);

  if (!isHave && Object.keys(ShortcutStartMap).indexOf(name) === -1) {
    // info 快捷方式不存在 移除
    if (id) {
      DesktopAppShortcutList.delShortcut(id);
    }
    return;
  }
  if (shortcut && name) {
    // info 注册应用全局快捷方式
    const globalAppShortcut = globalShortcut.register(shortcut, () => {
      openDesktopLnk(name);
    });

    if (id) {
      registerCallback?.(id, +globalAppShortcut);
    }
  }
}

export async function unRegisterWallpaperGlobalShortcut() {
  const list = await DesktopAppShortcutList.queryAll({
    open: 1,
    global: 1,
  });

  list.map((item) => {
    if (item.shortcut) {
      globalShortcut.unregister(item.shortcut);
    }
  });

  return;
}
