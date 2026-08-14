import {
  app,
  shell,
  BrowserWindow,
  clipboard,
  dialog,
  nativeImage,
  screen,
  desktopCapturer,
  SaveDialogReturnValue,
  ipcMain,
} from 'electron';
import path from 'node:path';
import { writeFile, existsSync, mkdirSync } from 'node:fs';
import {
  HDR_TONEMAP_ALGORITHM,
  HDR_TONEMAP_EXPOSURE,
  HDR_WGC_BGRA_FALLBACK,
} from '../../../config/config';
import { PreloadPath, ScreenshotsPath } from '../../../main';
import { IpcMainKey } from '../../../consts';
import { captureScreen } from '../../native/capture';

let shotScreenWin: BrowserWindow | null = null;
// 兼容旧逻辑的最近一次截图数据（单显示器用）
// 多显示器模式：不使用单显示器最近截图缓存
// 新增：多显示器窗口池
const shotWindows = new Map<number, BrowserWindow>();

function createHiddenWindowForDisplay(
  display: Electron.Display,
): BrowserWindow {
  const win = new BrowserWindow({
    title: 'Yuna 截图',
    show: false,
    useContentSize: false,
    thickFrame: false,
    opacity: 0,
    movable: true,
    frame: false,
    resizable: false,
    hasShadow: false,
    transparent: true,
    fullscreenable: false,
    fullscreen: false,
    simpleFullscreen: false,
    alwaysOnTop: false,
    skipTaskbar: true,
    backgroundColor: 'rgba(0, 0, 0, 0)',
    focusable: false,
    webPreferences: {
      webSecurity: false,
      devTools: true,
      nodeIntegration: true,
      nodeIntegrationInWorker: true,
      contextIsolation: true,
      webviewTag: true,
      preload: PreloadPath,
    },
  });

  // 绑定到对应显示器区域
  win.setBounds(display.bounds);
  win.loadURL(ScreenshotsPath);

  win.once('ready-to-show', () => {
    // 初始状态：不可见、不可操作、非置顶
    try {
      win.setIgnoreMouseEvents(true);
      win.setOpacity(0);
      win.setAlwaysOnTop(false);
    } catch {
      void 0;
    }
  });

  // 显示/隐藏时，控制可聚焦性以避免抢焦点
  win.on('show', () => {
    try {
      win.setFocusable(true);
    } catch {
      void 0;
    }
  });
  win.on('hide', () => {
    try {
      win.setFocusable(false);
    } catch {
      void 0;
    }
  });

  return win;
}

function resetWindowToInitial(win: BrowserWindow) {
  if (win.isDestroyed()) return;
  win.webContents.send(IpcMainKey.ShotScreenHideWin);
  try {
    win.setIgnoreMouseEvents(true);
    win.setAlwaysOnTop(false);
    win.setOpacity(0);
  } catch {
    void 0;
  }
  win.hide();
}

function syncShotWindows() {
  const displays = screen.getAllDisplays();
  const liveIds = new Set(displays.map((d) => d.id));

  // 移除已不存在的显示器窗口
  for (const [id, w] of shotWindows.entries()) {
    if (!liveIds.has(id)) {
      if (!w.isDestroyed()) w.destroy();
      shotWindows.delete(id);
    }
  }

  // 为当前显示器创建或更新窗口
  for (const d of displays) {
    const existing = shotWindows.get(d.id);
    if (!existing || existing.isDestroyed()) {
      const win = createHiddenWindowForDisplay(d);
      shotWindows.set(d.id, win);
    } else {
      existing.setBounds(d.bounds);
    }
  }
}

function initShotScreen() {
  if (app.isReady()) {
    syncShotWindows();
  } else {
    app.once('ready', () => {
      syncShotWindows();
    });
  }

  // 监听显示器变化
  screen.on('display-added', (_event, newDisplay) => {
    const win = createHiddenWindowForDisplay(newDisplay);
    shotWindows.set(newDisplay.id, win);
  });

  screen.on('display-removed', (_event, oldDisplay) => {
    const win = shotWindows.get(oldDisplay.id);
    if (win && !win.isDestroyed()) win.destroy();
    shotWindows.delete(oldDisplay.id);
  });

  screen.on('display-metrics-changed', (_event, display) => {
    const win = shotWindows.get(display.id);
    if (win && !win.isDestroyed()) {
      win.setBounds(display.bounds);
    }
  });

  // 独占显示器选择：收到渲染端上报后，隐藏其他显示器窗口
  ipcMain.on(IpcMainKey.ShotScreenFocusDisplay, (_event, payload) => {
    const id =
      typeof payload === 'number' ? payload : (payload?.displayId as number);
    if (!id) return;
    for (const [wid, w] of shotWindows.entries()) {
      if (wid !== id && w && !w.isDestroyed()) {
        resetWindowToInitial(w);
      }
    }
  });
}

// ... existing code ...
function createShotScreenWin(): BrowserWindow {
  // 兼容旧接口：在主显示器上创建一个隐藏窗口并纳入池
  const primary = screen.getPrimaryDisplay();
  const win = createHiddenWindowForDisplay(primary);
  shotWindows.set(primary.id, win);
  shotScreenWin = win;
  return win;
}

// 关闭截图窗口（改为：还原初始不可见不可操作，不销毁）
function closeShotScreenWin() {
  if (!shotScreenWin || shotScreenWin.isDestroyed()) {
    shotScreenWin = null;
    return;
  }
  // 还原所有截图窗口
  for (const [, w] of shotWindows.entries()) {
    if (w && !w.isDestroyed()) {
      resetWindowToInitial(w);
    }
  }
  shotScreenWin = null;
}

// 打开所有显示器的截图窗口（多显示器可自由切换）
async function openShotScreenWin() {
  const displays = screen.getAllDisplays();
  const shots: Array<{ display: Electron.Display; img: string | null }> = [];
  for (const d of displays) {
    try {
      const data = await getShotScreenImg(d.id);
      shots.push({ display: d, img: data?.img ?? null });
    } catch {
      shots.push({ display: d, img: null });
    }
  }

  for (const d of displays) {
    let win = shotWindows.get(d.id);
    if (!win || win.isDestroyed()) {
      win = createHiddenWindowForDisplay(d);
      shotWindows.set(d.id, win);
    }
    win.setBounds(d.bounds);
    try {
      win.setIgnoreMouseEvents(false);
      win.setAlwaysOnTop(true, 'screen-saver');
      win.setOpacity(1);
      win.setFocusable(true);
    } catch {
      void 0;
    }
    const shot = shots.find((s) => s.display.id === d.id);
    const payload = shot?.img
      ? { img: shot.img, displayId: d.id }
      : { img: '', displayId: d.id };
    win.webContents.send(IpcMainKey.ShotScreenShowWin, payload);
    win.show();
    shotScreenWin = win;
  }
}

// 展示截图窗口并向渲染进程发送当前屏幕截图（复用 open 逻辑）
async function showShotScreenWin() {
  await openShotScreenWin();
}

function hideShotScreenWin() {
  // 隐藏所有截图窗口并恢复初始逻辑
  for (const [, w] of shotWindows.entries()) {
    if (w && !w.isDestroyed()) {
      resetWindowToInitial(w);
    }
  }
}

function minimizeShotScreenWin() {
  shotScreenWin?.minimize();
}

function maximizeShotScreenWin() {
  shotScreenWin?.maximize();
}

function unmaximizeShotScreenWin() {
  shotScreenWin?.unmaximize();
}

// 保存图片到本地（默认到 Yuna Files/ss）
async function downloadImg(file: {
  fileName: string;
  fileData: string;
  bounds?: Electron.Rectangle;
  isPin?: boolean;
  isShow?: boolean;
}) {
  const defaultPath = file.fileName;
  const isPin = file.isPin;
  const isShow = file.isShow;
  const defaultFullPath = path.join(app.getPath('downloads'), defaultPath);

  const res = (isShow &&
    (await dialog.showSaveDialog({
      defaultPath: defaultFullPath,
      filters: [{ name: 'Images', extensions: ['png', 'jpg', 'gif'] }],
    }))) as SaveDialogReturnValue;

  if (!res?.canceled || isPin) {
    const imagePath = isShow
      ? (res?.filePath ?? defaultFullPath)
      : path.join(app.getPath('downloads'), defaultPath);
    const directory = path.dirname(imagePath!);
    if (!existsSync(directory)) {
      mkdirSync(directory, { recursive: true });
    }
    const imgData = nativeImage
      .createFromDataURL(file.fileData)
      .toPNG() as unknown as string;
    writeFile(imagePath!, imgData, (err) => {
      if (!err) {
        // 写入完成后打开对应路径文件夹
        shell.openPath(directory);
      }
    });
  }
}

// 复制图片到剪贴板（传入文件路径）
function copyImg(filePath: string) {
  const data = Buffer.from(`file://${encodeURI(filePath)}`, 'utf-8');
  clipboard.writeBuffer('image/png', data);
}

function setShotScreenAlwaysOnTop(isOnTop: boolean) {
  shotScreenWin?.setAlwaysOnTop(!!isOnTop, 'screen-saver');
}

function setShotScreenBounds(bounds: Electron.Rectangle) {
  if (!shotScreenWin || shotScreenWin.isDestroyed()) return;
  shotScreenWin.setBounds(bounds);
}

// 新增：返回当前显示器的截图（base64 DataURL）
export async function getShotScreenImg(displayId?: number) {
  const cursorPoint = screen.getCursorScreenPoint();
  const nearestDisplay = screen.getDisplayNearestPoint(cursorPoint);
  const display =
    typeof displayId === 'number'
      ? screen.getAllDisplays().find((d) => d.id === displayId) ||
        nearestDisplay
      : nearestDisplay;
  const { width, height } = display.size;
  const res = captureScreen(display.id, {
    width,
    height,
    format: 'png',
    toneMap: true,
    preferWGC: true,
    exposure: HDR_TONEMAP_EXPOSURE,
    algorithm: HDR_TONEMAP_ALGORITHM,
    wgcAllowBGRAFallback: HDR_WGC_BGRA_FALLBACK,
    boundsX: display.bounds.x,
    boundsY: display.bounds.y,
    boundsW: display.bounds.width,
    boundsH: display.bounds.height,
  });
  if (res && res.data && Buffer.isBuffer(res.data)) {
    const base64 = res.data.toString('base64');
    const img = `data:image/png;base64,${base64}`;
    return { img, display };
  }

  const sources = await desktopCapturer.getSources({
    types: ['window', 'screen'],
    thumbnailSize: { width, height },
  });
  let source = sources.find(
    (e: Electron.DesktopCapturerSource) =>
      parseInt(e.display_id, 10) === display.id,
  );
  if (!source) {
    source = sources[0];
  }
  const thumb = source.thumbnail;
  const size = thumb.getSize();
  const bitmap = Buffer.from(thumb.toBitmap());
  const exp = HDR_TONEMAP_EXPOSURE;
  for (let i = 0; i < bitmap.length; i += 4) {
    bitmap[i] = Math.min(255, Math.round(bitmap[i] * exp));
    bitmap[i + 1] = Math.min(255, Math.round(bitmap[i + 1] * exp));
    bitmap[i + 2] = Math.min(255, Math.round(bitmap[i + 2] * exp));
    // bitmap[i + 3] alpha 保持不变
  }
  const adjusted = nativeImage.createFromBitmap(bitmap, {
    width: size.width,
    height: size.height,
  });
  const img = adjusted.toDataURL();
  return { img, display };
}

export {
  initShotScreen,
  closeShotScreenWin,
  copyImg,
  createShotScreenWin,
  downloadImg,
  hideShotScreenWin,
  maximizeShotScreenWin,
  minimizeShotScreenWin,
  openShotScreenWin,
  showShotScreenWin,
  unmaximizeShotScreenWin,
  setShotScreenAlwaysOnTop,
  setShotScreenBounds,
};
