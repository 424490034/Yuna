import { IpcMainKey } from '../../consts';
import { DesktopPlayKeys } from '../../../renderer/src/features/videoDesktop/consts/desktopPlay';
import { DesktopVideoPlayControl } from '../nodeServer/store/desktopWallpaper/desktopVideoPlayControl';
import { DesktopWallpaper } from '../nodeServer/store/desktopWallpaper';
import { DesktopWallpaperModel } from '../nodeServer/types/desktopWallpaper';
import { setThumbarMenus } from '../thumbarFolder';
import { ElectronControlModel } from '../nodeServer/store/electron/control';
import { ElectronControlKey } from '../nodeServer/types/electron/control';
import { WallpaperWindows } from './state';
import { getWallpaperDisplayIdByIndex } from './wallpaperDisplayId';
import {
  getWallpaperWindowIds,
  isWallpaperScopeMatched,
  normalizeWallpaperScope,
} from './wallpaperScope';

// info 通知指定窗口切换音量
export function AssignVideoMuted(wallpaperWindowId: string, volume: number) {
  const control = DesktopVideoPlayControl.query();
  WallpaperWindows.map((item, index) => {
    const nowWallpaperId = getWallpaperDisplayIdByIndex(
      control.wallpaperIds,
      index,
    );
    if (nowWallpaperId === wallpaperWindowId && item?.webContents) {
      item.webContents.send(IpcMainKey.WallpaperVideoMuted, [
        wallpaperWindowId,
        volume,
      ]);
    }
  });
}

// info 通知切换歌单
export function checkoutPlayerList(playId?: number) {
  WallpaperWindows.map((item) => {
    if (item?.webContents) {
      item.webContents.send(IpcMainKey.WallpaperVideoPlayerListCheckout, [
        playId,
      ]);
    }
  });
}

// info 通知切换音量
export function VideoMuted() {
  WallpaperWindows.map((item) => {
    if (item?.webContents) {
      item.webContents.send(IpcMainKey.WallpaperVideoMuted);
    }
  });
}

// info 通知当前壁纸前进/后退
export function backVideoPlayer(type: 'next' | 'back', scope?: string[]) {
  const scopeIds = normalizeWallpaperScope(scope);
  const control = DesktopVideoPlayControl.query();
  WallpaperWindows.map((item, index) => {
    if (!item?.webContents) {
      return;
    }
    // info 仅对命中生效范围的窗口下发指令
    if (!isWallpaperScopeMatched(scopeIds, getWallpaperWindowIds(control, index))) {
      return;
    }
    item.webContents.send(IpcMainKey.WallpaperVideoFastForwardOrBack, [type]);
  });
}

// info 通知切换上一个视频
export function LastVideo(wallpaperWindowId?: string | string[]) {
  const scope = normalizeWallpaperScope(wallpaperWindowId);
  const control = DesktopVideoPlayControl.query();
  WallpaperWindows.map((item, index) => {
    if (!item?.webContents) {
      return;
    }
    // info 仅对命中生效范围的窗口下发指令
    if (!isWallpaperScopeMatched(scope, getWallpaperWindowIds(control, index))) {
      return;
    }
    item.webContents.send(IpcMainKey.WallpaperVideoLastCheckout);
  });
}

// info 通知切换下一个视频
export function NextVideo(wallpaperWindowId?: string | string[]) {
  const scope = normalizeWallpaperScope(wallpaperWindowId);
  const control = DesktopVideoPlayControl.query();
  WallpaperWindows.map((item, index) => {
    if (!item?.webContents) {
      return;
    }
    // info 仅对命中生效范围的窗口下发指令
    if (!isWallpaperScopeMatched(scope, getWallpaperWindowIds(control, index))) {
      return;
    }
    item.webContents.send(IpcMainKey.WallpaperVideoNextCheckout);
  });
}

// info 视频暂停或播放
export async function VideoPlayOrPause(
  type?: DesktopPlayKeys,
  scope?: string[],
) {
  const control = await DesktopVideoPlayControl.query();
  // info 更新托盘菜单状态
  if (type) {
    setThumbarMenus(type);
  }
  // info 未传入最新状态 则取原判断 并保存为最新值
  const playStatus = type
    ? type
    : control.playStatus === DesktopPlayKeys.Play
      ? DesktopPlayKeys.Pause
      : DesktopPlayKeys.Play;
  if (!type) {
    await DesktopVideoPlayControl.update({
      ...control,
      playStatus,
    });
  }

  const scopeIds = normalizeWallpaperScope(scope);
  WallpaperWindows.map((item, index) => {
    if (!item?.webContents) {
      return;
    }
    // info 仅对命中生效范围的窗口下发指令
    if (!isWallpaperScopeMatched(scopeIds, getWallpaperWindowIds(control, index))) {
      return;
    }
    item.webContents.send(IpcMainKey.WallpaperVideoPlayOrPause, [playStatus]);
  });
}

// info 视频指定播放
export async function VideoAssignedPlay(
  video: DesktopWallpaperModel,
): Promise<void> {
  const control = await DesktopVideoPlayControl.query();

  for (let index = 0; index < WallpaperWindows.length; index += 1) {
    const item = WallpaperWindows[index];
    const nowWallpaperId = getWallpaperDisplayIdByIndex(
      control.wallpaperIds,
      index,
    );

    const assignEntry = control.wallpaperAssignPlay
      ? control.wallpaperAssignPlay[nowWallpaperId]
      : undefined;

    const targetPlayId = assignEntry?.playId ?? control.playId;

    let sendVideo: DesktopWallpaperModel | undefined = video;

    if (targetPlayId !== undefined) {
      const detail = await DesktopWallpaper.detail(targetPlayId);
      sendVideo = detail || video;
    }

    if (item?.webContents && sendVideo) {
      item.webContents.send(IpcMainKey.WallpaperVideoAssignedPlay, [sendVideo]);
    }
  }
}

// info 指定窗口视频播放通知
export async function AssignVideoPlay(
  wallpaperWindowId: string,
  video: DesktopWallpaperModel,
): Promise<void> {
  const control = await DesktopVideoPlayControl.query();

  const assignEntry = control.wallpaperAssignPlay
    ? control.wallpaperAssignPlay[wallpaperWindowId]
    : undefined;

  const targetPlayId = assignEntry?.playId ?? control.playId;
  let sendVideo: DesktopWallpaperModel | undefined = video;

  if (targetPlayId !== undefined) {
    const detail = await DesktopWallpaper.detail(targetPlayId);
    sendVideo = detail || video;
  }

  WallpaperWindows.map((item, index) => {
    const nowWallpaperId = getWallpaperDisplayIdByIndex(
      control.wallpaperIds,
      index,
    );
    if (
      nowWallpaperId === wallpaperWindowId &&
      item?.webContents &&
      sendVideo
    ) {
      item.webContents.send(IpcMainKey.WallpaperVideoAssignedPlay, [sendVideo]);
    }
  });
}

// info 初始化缩略图菜单
export async function initThumbarMenus() {
  const isOpenVideoWallPaper = await ElectronControlModel.query(
    ElectronControlKey.IsOpenVideoWallPaper,
  );
  const control = await DesktopVideoPlayControl.query();

  if (isOpenVideoWallPaper) {
    setThumbarMenus(control.playStatus);
  }
}
