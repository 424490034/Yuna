import { BrowserWindow, screen } from 'electron';
import { PreloadPath, KKDesktopPath } from '../../../main';
import {
  initPetIdeEventBridge,
  registerPetWindow,
  pushPetSettingsSnapshot,
} from '../../petDesktop/petIdeEventBridge';
import type { PetDesktopStatus } from './types';

/** 桌宠窗口实例 */
let kkDesktopWin: BrowserWindow | null = null;

/** 构建窗口状态快照 */
function buildStatus(): PetDesktopStatus {
  if (!kkDesktopWin || kkDesktopWin.isDestroyed()) {
    return { exists: false, visible: false, bounds: null };
  }
  return {
    exists: true,
    visible: kkDesktopWin.isVisible(),
    bounds: kkDesktopWin.getBounds(),
  };
}

/** 关闭桌宠窗口 */
function closeKKDesktopWin(): void {
  if (kkDesktopWin && !kkDesktopWin.isDestroyed()) {
    kkDesktopWin.close();
  }
  kkDesktopWin = null;
}

/** 创建桌宠窗口（全屏点击穿透架构：窗口覆盖主屏工作区，宠物区域交互由渲染层命中检测控制） */
function createKKDesktopWin(): BrowserWindow {
  const workArea = screen.getPrimaryDisplay().workArea;
  kkDesktopWin = new BrowserWindow({
    title: 'Yuna 桌面宠物',
    show: false,
    useContentSize: false,
    thickFrame: false,
    opacity: 0,
    movable: false,
    frame: false,
    // info 全屏穿透窗固定尺寸不可调整
    resizable: false,
    hasShadow: false,
    transparent: true,
    fullscreenable: false,
    fullscreen: false,
    simpleFullscreen: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    focusable: true,
    backgroundColor: '#00000000',
    x: workArea.x,
    y: workArea.y,
    width: workArea.width,
    height: workArea.height,
    webPreferences: {
      webSecurity: true,
      devTools: true,
      nodeIntegration: false,
      nodeIntegrationInWorker: false,
      contextIsolation: true,
      sandbox: false,
      webviewTag: false,
      preload: PreloadPath,
    },
  });

  kkDesktopWin.loadURL(KKDesktopPath);
  // info 注册窗口引用并启动 ide 内核事件桥（幂等，供工作链路动画驱动）
  registerPetWindow(kkDesktopWin);
  initPetIdeEventBridge();
  kkDesktopWin.once('ready-to-show', () => {
    kkDesktopWin?.setOpacity(1);
    kkDesktopWin?.show();
    kkDesktopWin?.setAlwaysOnTop(true, 'screen-saver');
    kkDesktopWin?.setIgnoreMouseEvents(true, { forward: true });
    // info 首帧推送当前设置快照（桌宠挂载即生效，避免等待首次设置变更）
    pushPetSettingsSnapshot();
  });
  kkDesktopWin.on('blur', () => {
    if (kkDesktopWin && !kkDesktopWin.isDestroyed()) {
      kkDesktopWin.setAlwaysOnTop(true, 'screen-saver');
    }
  });
  kkDesktopWin.on('focus', () => {
    if (kkDesktopWin && !kkDesktopWin.isDestroyed()) {
      kkDesktopWin.setAlwaysOnTop(true, 'screen-saver');
    }
  });
  kkDesktopWin.on('closed', () => {
    registerPetWindow(null);
    kkDesktopWin = null;
  });

  return kkDesktopWin;
}

/** 打开桌宠窗口（不存在则创建） */
function openKKDesktopWin(): PetDesktopStatus {
  if (!kkDesktopWin || kkDesktopWin.isDestroyed()) {
    createKKDesktopWin();
  } else {
    kkDesktopWin.show();
    kkDesktopWin.setAlwaysOnTop(true, 'screen-saver');
  }
  return buildStatus();
}

/** 显示桌宠窗口（不存在则创建） */
function showKKDesktopWin(): PetDesktopStatus {
  return openKKDesktopWin();
}

/** 隐藏桌宠窗口 */
function hideKKDesktopWin(): PetDesktopStatus {
  kkDesktopWin?.hide();
  return buildStatus();
}

/** 获取桌宠窗口状态 */
function getKKDesktopStatus(): PetDesktopStatus {
  return buildStatus();
}

/** 设置桌宠窗口鼠标穿透（true=全屏穿透，false=宠物区域可交互） */
function setKKDesktopWinMouseIgnore(forward: boolean): PetDesktopStatus {
  if (kkDesktopWin && !kkDesktopWin.isDestroyed()) {
    kkDesktopWin.setIgnoreMouseEvents(forward, { forward: true });
  }
  return buildStatus();
}

/** 获取桌宠窗口实例（未创建/已销毁返回 null） */
function getKKDesktopWin(): BrowserWindow | null {
  if (kkDesktopWin?.isDestroyed()) {
    kkDesktopWin = null;
  }
  return kkDesktopWin;
}

export {
  closeKKDesktopWin,
  getKKDesktopStatus,
  getKKDesktopWin,
  hideKKDesktopWin,
  openKKDesktopWin,
  setKKDesktopWinMouseIgnore,
  showKKDesktopWin,
};
