import {
  app,
  shell,
  BrowserWindow,
  dialog,
  nativeImage,
  screen,
  desktopCapturer,
  SaveDialogReturnValue,
  ipcMain,
} from 'electron';
import path from 'node:path';
import { writeFile, existsSync, mkdirSync, readFileSync } from 'node:fs';
import {
  HDR_TONEMAP_ALGORITHM,
  HDR_TONEMAP_EXPOSURE,
  HDR_WGC_BGRA_FALLBACK,
} from '../../../config/config';
import { PreloadPath, ScreenshotsPath } from '../../../main';
import { IpcMainKey } from '../../../consts';
import { captureScreen } from '../../native/capture';
import { writeClipboardImageBuffer } from '../../clipboard/clipboardW3c';

let shotScreenWin: BrowserWindow | null = null;
// 多显示器窗口池（按需创建，截图结束后销毁）
const shotWindows = new Map<number, BrowserWindow>();

// info 将窗口登记为当前操作目标：多显示器下置顶/最小化/边界等操作只作用于用户正在交互的窗口
function markActiveShotWindow(win: BrowserWindow): void {
  shotScreenWin = win;
}

// info 每窗口待投递截图载荷（按 webContents.id 索引）：
// info 按需建窗时渲染层可能尚未完成挂载，先暂存，收到渲染层就绪上报后补投，避免首帧丢失
const pendingPayloads = new Map<
  number,
  { img: string; displayId: number }
>();

// info 渲染层就绪后补投当前截图载荷（幂等：载荷只保留最近一次）
ipcMain.on(IpcMainKey.ShotScreenRendererReady, (event) => {
  const payload = pendingPayloads.get(event.sender.id);
  if (!payload) return;
  event.sender.send(IpcMainKey.ShotScreenShowWin, payload);
});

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
      // info 截图页仅通过 preload 桥接与 nodeServer 通信，关闭渲染层 Node 集成以降低每窗口内存
      nodeIntegration: false,
      nodeIntegrationInWorker: false,
      contextIsolation: true,
      // info preload 依赖 node 内置模块（electron-store/fs 等），沙箱会禁用其 require 能力，
      // info 故须显式关闭沙箱，否则 window.electron 桥接缺失、截图载荷无法送达渲染层
      sandbox: false,
      webviewTag: false,
      preload: PreloadPath,
    },
  });

  // 绑定到对应显示器区域
  win.setBounds(display.bounds);
  // info 初始态在此直接写入：ready-to-show 可能晚于首次 show()，若在那时重置会把已打开的截图窗
  // info 重新置为透明/置底/不可交互（首次呼出瞬间不可见），故不依赖 ready-to-show 初始化
  try {
    win.setIgnoreMouseEvents(true);
    win.setOpacity(0);
    win.setAlwaysOnTop(false);
  } catch {
    void 0;
  }
  // info 页面加载完成前即调用 loadURL 返回的 Promise，供调用方等待首帧；此处不 await，
  // info 渲染层挂载后就绪上报由 ShotScreenRendererReady 补偿首帧推送
  void win.loadURL(ScreenshotsPath);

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

// info 销毁全部截图窗口并清理载荷缓存（按需创建策略：截图结束后不保留窗口）
function destroyAllShotWindows() {
  for (const [, w] of shotWindows.entries()) {
    if (w && !w.isDestroyed()) {
      w.destroy();
    }
  }
  shotWindows.clear();
  pendingPayloads.clear();
  shotScreenWin = null;
}

// info 按需为指定显示器创建截图窗口（已存在则复用）
function ensureShotWindow(display: Electron.Display): BrowserWindow {
  let win = shotWindows.get(display.id);
  if (!win || win.isDestroyed()) {
    win = createHiddenWindowForDisplay(display);
    shotWindows.set(display.id, win);
  }
  win.setBounds(display.bounds);
  return win;
}

function initShotScreen() {
  // info 按需创建策略：启动时不预建任何截图窗口，仅在快捷键/托盘触发时建窗

  // 监听显示器变化：仅同步已存在窗口的边界，不为新显示器预建窗口
  screen.on('display-added', () => {
    // info 已打开截图时为新显示器补建窗口并推送对应截图
    if (shotWindows.size === 0) return;
    void openShotScreenWin();
  });

  screen.on('display-removed', (_event, oldDisplay) => {
    const win = shotWindows.get(oldDisplay.id);
    if (win && !win.isDestroyed()) win.destroy();
    shotWindows.delete(oldDisplay.id);
    // info 同步清理该窗口的待投递载荷，避免显示器插拔后缓存无限累积
    if (win) pendingPayloads.delete(win.webContents.id);
  });

  screen.on('display-metrics-changed', (_event, display) => {
    const win = shotWindows.get(display.id);
    if (win && !win.isDestroyed()) {
      win.setBounds(display.bounds);
    }
  });

  // 无障碍式独占：渲染端上报当前交互显示器，同时登记为活跃窗口，供置顶/边界操作定位
  ipcMain.on(IpcMainKey.ShotScreenFocusDisplay, (_event, payload) => {
    const id =
      typeof payload === 'number' ? payload : (payload?.displayId as number);
    if (!id) return;
    const activeWin = shotWindows.get(id);
    if (activeWin && !activeWin.isDestroyed()) {
      markActiveShotWindow(activeWin);
    }
    for (const [wid, w] of shotWindows.entries()) {
      if (wid !== id && w && !w.isDestroyed()) {
        resetWindowToInitial(w);
      }
    }
  });
}

// ... existing code ...
function createShotScreenWin(): BrowserWindow {
  // 兼容旧接口：在主显示器上创建一个截图窗口并纳入池
  const primary = screen.getPrimaryDisplay();
  const win = ensureShotWindow(primary);
  markActiveShotWindow(win);
  return win;
}

// 关闭截图窗口：销毁全部窗口释放渲染进程资源（下次呼出时按需重建）
function closeShotScreenWin() {
  destroyAllShotWindows();
}

// 打开所有显示器的截图窗口（多显示器可自由切换）
async function openShotScreenWin() {
  const displays = screen.getAllDisplays();
  const shots: Array<{ display: Electron.Display; img: string | null }> = [];
  // info 先并发抓屏，再建窗，缩短窗口空等的观测时间
  await Promise.all(
    displays.map(async (d) => {
      try {
        const data = await getShotScreenImg(d.id);
        shots.push({ display: d, img: data?.img ?? null });
      } catch {
        shots.push({ display: d, img: null });
      }
    }),
  );

  for (const d of displays) {
    const win = ensureShotWindow(d);
    try {
      win.setIgnoreMouseEvents(false);
      win.setAlwaysOnTop(true, 'screen-saver');
      win.setOpacity(1);
      win.setFocusable(true);
    } catch {
      void 0;
    }
    const shot = shots.find((s) => s.display.id === d.id);
    const payload = { img: shot?.img ?? '', displayId: d.id };
    // info 载荷先入待投递缓存：窗口刚创建时渲染层可能未挂载，
    // info 由 ShotScreenRendererReady 上报后补投；已挂载窗口则直接投递
    pendingPayloads.set(win.webContents.id, payload);
    if (!win.webContents.isLoading()) {
      win.webContents.send(IpcMainKey.ShotScreenShowWin, payload);
    }
    win.show();
    markActiveShotWindow(win);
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

// info 遍历窗口池中的全部存活窗口（辅助函数统一作用于所有显示器的截图窗）
function forEachShotWindow(fn: (win: BrowserWindow) => void): void {
  for (const [, win] of shotWindows.entries()) {
    if (win && !win.isDestroyed()) {
      fn(win);
    }
  }
}

function minimizeShotScreenWin() {
  forEachShotWindow((win) => win.minimize());
}

function maximizeShotScreenWin() {
  forEachShotWindow((win) => win.maximize());
}

function unmaximizeShotScreenWin() {
  forEachShotWindow((win) => win.unmaximize());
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
  try {
    void writeClipboardImageBuffer(readFileSync(filePath)).catch((error: unknown) => {
      console.error('复制图片到剪贴板失败', error);
    });
  } catch (error) {
    console.error('读取截图文件失败', error);
  }
}

function setShotScreenAlwaysOnTop(isOnTop: boolean) {
  forEachShotWindow((win) => win.setAlwaysOnTop(!!isOnTop, 'screen-saver'));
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
