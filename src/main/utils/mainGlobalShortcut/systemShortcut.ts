// info 系统自带应用快捷键注册
import { globalShortcut } from 'electron';
import { RegisterWindowProps } from './wallpaperGlobalShortcut';
import {
  openControlPanel,
  openFileExplorer,
  openMyComputer,
  openNetwork,
  openRecycleBin,
  openSettings,
  openUserProfiles,
} from '../windowOrder';
import { openShotScreenWin } from '../routerWin/screenshot/win';
import { openRecorderFullScreenWin } from '../routerWin/recorderFullScreen/win';
import { nextTrack, previousTrack, togglePlayback } from '../native/nowPlaying';

// info 我的电脑 （此电脑）
export function registerMyComputerShortcut({
  shortcut,
  registerCallback,
  id,
}: RegisterWindowProps) {
  if (!shortcut) {
    return;
  }

  const minSuccess = globalShortcut.register(shortcut, () => {
    openMyComputer();
  });

  if (id) {
    registerCallback?.(id, +minSuccess);
  }
}

// info 回收站
export function registerRecycleBinShortcut({
  shortcut,
  registerCallback,
  id,
}: RegisterWindowProps) {
  if (!shortcut) {
    return;
  }

  const minSuccess = globalShortcut.register(shortcut, () => {
    openRecycleBin();
  });

  if (id) {
    registerCallback?.(id, +minSuccess);
  }
}

// info 控制面板
export function registerControlPanelShortcut({
  shortcut,
  registerCallback,
  id,
}: RegisterWindowProps) {
  if (!shortcut) {
    return;
  }

  const minSuccess = globalShortcut.register(shortcut, () => {
    openControlPanel();
  });

  if (id) {
    registerCallback?.(id, +minSuccess);
  }
}

// info 网络和共享中心
export function registerNetworkShortcut({
  shortcut,
  registerCallback,
  id,
}: RegisterWindowProps) {
  if (!shortcut) {
    return;
  }

  const minSuccess = globalShortcut.register(shortcut, () => {
    openNetwork();
  });

  if (id) {
    registerCallback?.(id, +minSuccess);
  }
}

// info 文件资源管理器
export function registerFileExplorerShortcut({
  shortcut,
  registerCallback,
  id,
}: RegisterWindowProps) {
  if (!shortcut) {
    return;
  }

  const minSuccess = globalShortcut.register(shortcut, () => {
    openFileExplorer();
  });

  if (id) {
    registerCallback?.(id, +minSuccess);
  }
}

// info 设置面板
export function registerSettingsShortcut({
  shortcut,
  registerCallback,
  id,
}: RegisterWindowProps) {
  if (!shortcut) {
    return;
  }

  const minSuccess = globalShortcut.register(shortcut, () => {
    openSettings();
  });

  if (id) {
    registerCallback?.(id, +minSuccess);
  }
}

// info 用户文件夹
export function registerUserProfilesShortcut({
  shortcut,
  registerCallback,
  id,
}: RegisterWindowProps) {
  if (!shortcut) {
    return;
  }

  const minSuccess = globalShortcut.register(shortcut, () => {
    openUserProfiles();
  });

  if (id) {
    registerCallback?.(id, +minSuccess);
  }
}

// info 截图全局快捷键注册
export function registerScreenshotsShortcut({
  shortcut,
  registerCallback,
  id,
}: RegisterWindowProps) {
  if (!shortcut) {
    return;
  }

  const minSuccess = globalShortcut.register(shortcut, () => {
    openShotScreenWin();
  });

  if (id) {
    registerCallback?.(id, +minSuccess);
  }
}

// info 录屏全局快捷键注册
export function registerRecorderFullScreenShortcut({
  shortcut,
  registerCallback,
  id,
}: RegisterWindowProps) {
  if (!shortcut) {
    return;
  }

  const minSuccess = globalShortcut.register(shortcut, () => {
    openRecorderFullScreenWin();
  });

  if (id) {
    registerCallback?.(id, +minSuccess);
  }
}

// info 全局音视频播放/暂停
export function registerGlobalAudioVideoToggleShortcut({
  shortcut,
  registerCallback,
  id,
}: RegisterWindowProps) {
  if (!shortcut) {
    return;
  }

  const minSuccess = globalShortcut.register(shortcut, () => {
    // 调用全局音视频播放/暂停 API
    togglePlayback();
  });

  if (id) {
    registerCallback?.(id, +minSuccess);
  }
}

// info 全局音视频上一曲
export function registerGlobalAudioVideoPrevShortcut({
  shortcut,
  registerCallback,
  id,
}: RegisterWindowProps) {
  if (!shortcut) {
    return;
  }

  const minSuccess = globalShortcut.register(shortcut, () => {
    // 调用全局音视频上一曲 API
    previousTrack();
  });

  if (id) {
    registerCallback?.(id, +minSuccess);
  }
}

// info 全局音视频下一曲
export function registerGlobalAudioVideoNextShortcut({
  shortcut,
  registerCallback,
  id,
}: RegisterWindowProps) {
  if (!shortcut) {
    return;
  }

  const minSuccess = globalShortcut.register(shortcut, () => {
    // 调用全局音视频下一曲 API
    nextTrack();
  });

  if (id) {
    registerCallback?.(id, +minSuccess);
  }
}
