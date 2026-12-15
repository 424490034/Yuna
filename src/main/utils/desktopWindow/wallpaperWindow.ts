import { BrowserWindow, screen } from 'electron';
import * as os from 'os';
import { ElectronControlModel } from '../nodeServer/store/electron/control';
import { PreloadPath, WallpaperPath } from '../../main';
import { DesktopWallpaper } from '../nodeServer/store/desktopWallpaper';
import { sendNotification } from '../ElectronNotification';
import { DesktopVideoPlayControl } from '../nodeServer/store/desktopWallpaper/desktopVideoPlayControl';
import { WallpaperAttachConfigStore } from '../nodeServer/store/desktopWallpaper/wallpaperAttachConfig';
import {
  DefaultWallpaperAttachConfig,
  WallpaperAttachConfigType,
} from '../nodeServer/types/desktopWallpaper/wallpaperAttachConfig';
import { isDevelopment } from '../../config/config';
import { refreshTrayRegister } from '../tray';
import { clearThumbarMenus, setThumbarMenus } from '../thumbarFolder';
import { ElectronControlKey } from '../nodeServer/types/electron/control';
import { DesktopPlayKeys } from '../../../renderer/src/features/videoDesktop/consts/desktopPlay';
import { debugLogger } from '../logger';
import {
  monitorManager,
  createFullScreenCheckFn,
  createIdleCheckFn,
  createBatterySaverCheckFn,
  createLockScreenCheckFn,
} from './monitorManager';
import { getNative } from './native';
import type { WebNative } from './native';
import type { TaskbarAccentState } from '../../types/native';
import {
  WallpaperWindows,
  setWallpaperWindows,
  getIsOpening,
  setIsOpening,
  getOpenCancelToken,
  incrementOpenCancelToken,
  getVolumeApplyTimer,
  setVolumeApplyTimer,
  setVolumeRetryCount,
  getIsAdjusting,
  setIsAdjusting,
  getHealthCheckTimer,
  setHealthCheckTimer,
} from './state';
import { VideoPlayOrPause } from './videoControl';
import { applyWallpaperVolume } from './volumeControl';
import {
  pauseWallpaper,
  resetWallpaperVisibilityState,
  resumeWallpaper,
} from './wallpaperHealth';
import {
  createLegacyWallpaperDisplayId,
  createWallpaperDisplayId,
} from './wallpaperDisplayId';

type CreateDesktopWindowProps = {
  xDip: number;
  yDip: number;
  xPhys: number;
  yPhys: number;
  index: number;
  display: Electron.Display;
  src: string;
  preloadSrc: string;
  attachConfig: WallpaperAttachConfigType;
};

type DisplayPosition =
  | { xDip: number; yDip: number; xPhys: number; yPhys: number }
  | undefined;

// info 壁纸窗口错峰创建间隔
const WALLPAPER_WINDOW_STAGGER_MS = 200;
// info 壁纸健康检查间隔(ms)
const WALLPAPER_HEALTH_CHECK_INTERVAL_MS = 5000;
// info 缓存壁纸窗口原生句柄，窗口销毁后仍可用于拆除原生附接状态
const wallpaperNativeHandles = new WeakMap<BrowserWindow, Buffer>();

// info 启动主线程健康检查定时器（窗口 API 统一在主线程调用，避免后台线程竞争）
function startWallpaperHealthCheck(): void {
  const web = getNative() as WebNative;
  if (typeof web.startHealthCheck === 'function') {
    web.startHealthCheck(WALLPAPER_HEALTH_CHECK_INTERVAL_MS);
  }
  if (getHealthCheckTimer()) return;

  const timer = setInterval(() => {
    try {
      const current = getNative() as WebNative;
      if (typeof current.runHealthCheck === 'function') {
        current.runHealthCheck();
      }
    } catch (error) {
      debugLogger.log('error', error);
    }
  }, WALLPAPER_HEALTH_CHECK_INTERVAL_MS);
  setHealthCheckTimer(timer);
  debugLogger.info('[Wallpaper] 健康检查已启动');
}

// info 停止主线程健康检查定时器
function stopWallpaperHealthCheck(): void {
  const timer = getHealthCheckTimer();
  if (timer) {
    clearInterval(timer);
    setHealthCheckTimer(null);
  }
  const web = getNative() as WebNative;
  if (typeof web.stopHealthCheck === 'function') {
    web.stopHealthCheck();
  }
  debugLogger.info('[Wallpaper] 健康检查已停止');
}

// info 拆除原生附接状态（窗口销毁前或销毁后使用缓存句柄调用，避免残留已销毁句柄）
function detachWallpaperWindow(win: BrowserWindow | null | undefined): void {
  if (!win) return;
  try {
    const handle =
      wallpaperNativeHandles.get(win) ??
      (win.isDestroyed() ? undefined : win.getNativeWindowHandle());
    if (!handle) return;
    const web = getNative() as WebNative;
    if (typeof web.detach === 'function') {
      web.detach(handle);
    }
  } catch (error) {
    debugLogger.log('error', error);
  }
}

// info 等待指定时间用于错峰创建
function delay(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

// info 读取壁纸窗口附加配置
function queryAttachConfig(): WallpaperAttachConfigType {
  return WallpaperAttachConfigStore.query() ?? DefaultWallpaperAttachConfig;
}

// info 迁移旧索引壁纸窗口配置到稳定显示器ID
function migrateLegacyWallpaperControl(
  control: ReturnType<typeof DesktopVideoPlayControl.query>,
  stableWallpaperId: string,
  legacyWallpaperId: string,
): ReturnType<typeof DesktopVideoPlayControl.query> {
  const legacyAssign = control.wallpaperAssignPlay?.[legacyWallpaperId];
  const legacyVolume = control.wallpaperVolumes?.[legacyWallpaperId];
  const nextAssignPlay =
    legacyAssign && !control.wallpaperAssignPlay?.[stableWallpaperId]
      ? {
          ...(control.wallpaperAssignPlay || {}),
          [stableWallpaperId]: legacyAssign,
        }
      : control.wallpaperAssignPlay;
  const nextVolumes =
    typeof legacyVolume === 'number' &&
    control.wallpaperVolumes?.[stableWallpaperId] === undefined
      ? {
          ...(control.wallpaperVolumes || {}),
          [stableWallpaperId]: legacyVolume,
        }
      : control.wallpaperVolumes;

  if (
    nextAssignPlay !== control.wallpaperAssignPlay ||
    nextVolumes !== control.wallpaperVolumes
  ) {
    return {
      ...control,
      wallpaperAssignPlay: nextAssignPlay,
      wallpaperVolumes: nextVolumes,
    };
  }

  return control;
}

// info 判断当前系统是否为Win10
function isWindows10(): boolean {
  const rel = os.release().split('.');
  const buildNum = Number(rel[2] ?? '0');
  return buildNum < 22000;
}

// info 获取实际生效的窗口圆角配置
function getEffectiveCornerPreference(
  attachConfig: WallpaperAttachConfigType,
): number {
  return isWindows10()
    ? DefaultWallpaperAttachConfig.cornerPreference
    : attachConfig.cornerPreference;
}

// info 获取实际生效的窗口透明度配置
function getEffectiveWindowTransparency(
  attachConfig: WallpaperAttachConfigType,
): number {
  return isWindows10()
    ? DefaultWallpaperAttachConfig.windowTransparency
    : attachConfig.windowTransparency;
}

// info 生成原生桌面附加参数
function createNativeAttachOptions(
  display: Electron.Display,
  attachConfig: WallpaperAttachConfigType,
  xPhys: number,
  yPhys: number,
) {
  return {
    transparent: false,
    x: xPhys,
    y: yPhys,
    widthPx: Math.round(display.bounds.width * display.scaleFactor),
    heightPx: Math.round(display.bounds.height * display.scaleFactor),
    forwardMouseInput: attachConfig.forwardMouseInput,
    forwardKeyboardInput: attachConfig.forwardKeyboardInput,
    mouseFilter: attachConfig.mouseFilter,
    preferIconWorkerW: true,
    aboveIcons: attachConfig.aboveIcons,
    skipNativeMonitoring: attachConfig.performanceMode === 'powerSaving',
  };
}

// info 计算窗口位置
function calculateWindowPositions(
  displays: Electron.Display[],
): DisplayPosition[] {
  type DisplayWithNativeOrigin = Electron.Display & {
    nativeOrigin?: { x: number; y: number };
  };
  return displays.map((display) => {
    const d = display as DisplayWithNativeOrigin;
    const originXDip = d.nativeOrigin?.x ?? display.bounds.x;
    const originYDip = d.nativeOrigin?.y ?? display.bounds.y;
    const xDip = originXDip;
    const yDip = originYDip;
    const xPhys = Math.round(originXDip * display.scaleFactor);
    const yPhys = Math.round(originYDip * display.scaleFactor);
    return { xDip, yDip, xPhys, yPhys };
  });
}

// info 约束：每个 await 点之后必须检查 myToken !== openCancelToken，
// info 否则并发关闭时可能继续执行已取消的操作
export async function openDesktopWindow() {
  // info 防重入：避免并发调用导致重复窗口
  if (getIsOpening()) return WallpaperWindows;
  setIsOpening(true);
  // info 记录当前取消令牌，用于检测是否被 closeWallpaper 打断
  const myToken = getOpenCancelToken();
  try {
    const data = await DesktopWallpaper.queryWallpaper({
      page: 1,
      pageSize: 20,
    });

    // info 检查是否已被取消(显示器变化/手动关闭等场景)
    if (myToken !== getOpenCancelToken()) return;

    if (data.total === 0) {
      sendNotification({
        title: '壁纸窗口无法开启!',
        body: '请在乐享壁纸内,配置壁纸后开启',
      });
      return;
    }

    // info 开启软件关于乐享壁纸开关
    ElectronControlModel.update({
      isOpenVideoWallPaper: true,
    });

    // info 刷新托盘
    if (!isDevelopment) {
      refreshTrayRegister();
    }
    // info 获取所有屏幕
    const displays = screen.getAllDisplays();

    const positions = calculateWindowPositions(displays);
    const attachConfig = queryAttachConfig();
    const wallpaperPattern = attachConfig.wallpaperPattern;
    // info 节能模式跳过持续检测与定时任务注册
    const isPowerSavingMode = attachConfig.performanceMode === 'powerSaving';
    const wallpaperIds: string[] = [];
    let nextControl = DesktopVideoPlayControl.query();

    for (const [index, display] of displays.entries()) {
      if (index > 0) {
        // info 错峰等待：避免多个壁纸窗口同时创建导致性能冲击
        await delay(WALLPAPER_WINDOW_STAGGER_MS);
        if (myToken !== getOpenCancelToken()) return;
      }

      const position = positions[index];
      const wallpaperId = createWallpaperDisplayId(display);
      const legacyWallpaperId = createLegacyWallpaperDisplayId(index);
      nextControl = migrateLegacyWallpaperControl(
        nextControl,
        wallpaperId,
        legacyWallpaperId,
      );

      // info 逐次创建并等待窗口加载完成，避免多显示器同时创建导致卡顿
      const wallWindow = await createDesktopWindow({
        index,
        xDip: (position as DisplayPosition)?.xDip as number,
        yDip: (position as DisplayPosition)?.yDip as number,
        xPhys: (position as DisplayPosition)?.xPhys as number,
        yPhys: (position as DisplayPosition)?.yPhys as number,
        display: {
          ...display,
          workArea: display.bounds,
        },
        src: `${WallpaperPath}&wallpaperId=${wallpaperId}&pattern=${wallpaperPattern}`,
        preloadSrc: PreloadPath,
        attachConfig,
      });

      if (myToken !== getOpenCancelToken()) {
        // info 创建期间已被取消时销毁刚创建的窗口，避免遗留孤儿窗口
        detachWallpaperWindow(wallWindow);
        try {
          wallWindow.destroy();
        } catch {
          // 窗口可能已销毁，忽略错误
        }
        return;
      }

      WallpaperWindows.push(wallWindow);
      wallpaperIds.push(wallpaperId);
    }

    DesktopVideoPlayControl.update({
      ...nextControl,
      wallpaperIds,
      playStatus: DesktopPlayKeys.Pause,
    });
    setThumbarMenus(DesktopPlayKeys.Pause);

    if (isPowerSavingMode) {
      stopWallpaperHealthCheck();
      monitorManager.stop();
    } else {
      // info 启动主线程健康检查定时器
      startWallpaperHealthCheck();

      // info 注入 MonitorManager 暂停/恢复回调
      const nativeGetter: () => ReturnType<typeof getNative> = () =>
        getNative();
      monitorManager.injectCallbacks({
        onPauseHide: () => pauseWallpaper(),
        onPauseClose: () => hideWallpaperWindowByMonitor(),
        onResumeHide: () => resumeWallpaper(),
        onResumeClose: async () => {
          await openDesktopWindow();
        },
        nativeGetter,
      });

      // info 注册监控器并启动
      monitorManager.unregister('fullScreen');
      monitorManager.unregister('idle');
      monitorManager.unregister('batterySaver');
      monitorManager.unregister('lockScreen');

      if (attachConfig.smartPerformance) {
        monitorManager.register({
          reason: 'fullScreen',
          strategy: 'hide',
          checkFn: createFullScreenCheckFn(
            attachConfig.smartPerformanceThreshold,
            nativeGetter,
          ),
          interval: attachConfig.smartPerformanceInterval,
        });
      }
      if (attachConfig.idlePause) {
        monitorManager.register({
          reason: 'idle',
          strategy: 'hide',
          checkFn: createIdleCheckFn(
            attachConfig.idlePauseThreshold,
            nativeGetter,
          ),
          interval: 5000,
        });
      }
      if (attachConfig.batterySaverPause) {
        monitorManager.register({
          reason: 'batterySaver',
          strategy: 'hide',
          checkFn: createBatterySaverCheckFn(nativeGetter),
          interval: 10000,
        });
      }
      if (attachConfig.lockScreenPause) {
        monitorManager.register({
          reason: 'lockScreen',
          strategy: 'hide',
          checkFn: createLockScreenCheckFn(nativeGetter),
          interval: 3000,
        });
      }

      monitorManager.start();

      // info 任务栏透明化
      if (attachConfig.taskbarAccent) {
        monitorManager.setTaskbarAccentSafe(
          attachConfig.taskbarAccentState as TaskbarAccentState,
          attachConfig.taskbarAccentColor,
        );
      }

      // info 延迟应用壁纸音量(渲染进程PID需要窗口加载后才可用)
      setVolumeApplyTimer(
        setTimeout(() => {
          applyWallpaperVolume();
          setVolumeApplyTimer(null);
        }, 3000),
      );
    }

    return WallpaperWindows;
  } finally {
    // info 仅在令牌未变时重置防重入标记(被取消时不重置，由新调用负责)
    if (myToken === getOpenCancelToken()) {
      setIsOpening(false);
    }
  }
}

// info 应用Win11窗口样式
function applyWin11WindowStyle(
  wallWindow: BrowserWindow,
  web: ReturnType<typeof getNative>,
  attachConfig: WallpaperAttachConfigType,
): void {
  if (process.platform !== 'win32' || isWindows10()) return;
  try {
    web.setCornerPreference(
      wallWindow.getNativeWindowHandle(),
      getEffectiveCornerPreference(attachConfig),
    );
    if (typeof web.setRaisedDesktopStyle === 'function') {
      web.setRaisedDesktopStyle(wallWindow.getNativeWindowHandle());
      debugLogger.info('[Wallpaper] 已设置 Raised Desktop 样式 (HDR 支持)');
    }
    if (typeof web.setWindowLayered === 'function') {
      web.setWindowLayered(
        wallWindow.getNativeWindowHandle(),
        getEffectiveWindowTransparency(attachConfig),
      );
    }
  } catch {
    // info 窗口属性设置失败时忽略(窗口可能已销毁)
  }
}

// info 将壁纸窗口附加到桌面层
function attachWallpaperWindow(
  wallWindow: BrowserWindow,
  display: Electron.Display,
  attachConfig: WallpaperAttachConfigType,
  xPhys: number,
  yPhys: number,
): void {
  const web = getNative();
  const handle = wallWindow.getNativeWindowHandle();
  wallpaperNativeHandles.set(wallWindow, handle);
  web.attach(
    handle,
    createNativeAttachOptions(display, attachConfig, xPhys, yPhys),
  );
  applyWin11WindowStyle(wallWindow, web, attachConfig);
}

// info 创建桌面壁纸窗口（返回 Promise，在窗口加载完成后 resolve）
export function createDesktopWindow({
  display,
  src,
  preloadSrc,
  xDip,
  yDip,
  xPhys,
  yPhys,
  attachConfig,
}: CreateDesktopWindowProps): Promise<BrowserWindow> {
  return new Promise((resolve, reject) => {
    let wallWindow: BrowserWindow | null = null;
    wallWindow = new BrowserWindow({
      opacity: 0,
      frame: false,
      fullscreen: false,
      resizable: false,
      movable: false,
      minimizable: false,
      maximizable: false,
      useContentSize: false,
      thickFrame: false,
      x: xDip,
      y: yDip,
      width: display.bounds.width,
      height: display.bounds.height,
      skipTaskbar: true,
      alwaysOnTop: false,
      focusable: true,
      webPreferences: {
        // info 壁纸页仅通过 preload 桥接与 nodeServer 通信，关闭渲染层 Node 集成以降低每窗口内存
        webSecurity: false,
        devTools:
          (process as unknown as NodeJS.Process).env.NODE_ENV === 'development',
        nodeIntegration: false,
        nodeIntegrationInWorker: false,
        contextIsolation: true,
        // info preload 依赖 node 内置模块（electron-store/fs 等），沙箱会禁用其 require 能力，
        // info 故须显式关闭沙箱，否则 window.electron 桥接缺失、壁纸 IPC 全链路失效
        sandbox: false,
        webviewTag: false,
        preload: preloadSrc,
      },
    });

    wallWindow?.setBounds(display.bounds);

    wallWindow
      .loadURL(src)
      .then(() => {
        if (wallWindow) {
          try {
            attachWallpaperWindow(
              wallWindow,
              display,
              attachConfig,
              xPhys,
              yPhys,
            );
            wallWindow.showInactive();
            if (isDevelopment) {
              setTimeout(() => wallWindow?.webContents.openDevTools(), 3000);
            }
          } catch (error) {
            debugLogger.log('error', error);
          }
        }

        resolve(wallWindow as BrowserWindow);
        return null;
      })
      .catch((err) => {
        reject(err);
      });

    wallWindow.on('close', () => {
      wallWindow = null;
    });
  });
}

// info 安全关闭所有壁纸窗口（强制销毁，确保全部关闭）
function safeCloseWindows(windows: BrowserWindow[]): void {
  windows.forEach((item) => {
    if (item && !item.isDestroyed()) {
      detachWallpaperWindow(item);
      try {
        item.destroy();
      } catch {
        // 窗口可能已被系统关闭，忽略错误
      }
    }
  });
}

// info 关闭壁纸窗口
export function closeWallpaper(callback?: () => void) {
  // info 递增取消令牌，使正在执行的 openDesktopWindow 失效
  incrementOpenCancelToken();
  // info 重置防重入标记
  setIsOpening(false);

  // info 取消音量延迟应用定时器
  if (getVolumeApplyTimer()) {
    clearTimeout(getVolumeApplyTimer()!);
    setVolumeApplyTimer(null);
  }
  // info 重置音量重试计数器
  setVolumeRetryCount(0);

  // info 取消进行中的错峰恢复并重置挂起播放状态
  resetWallpaperVisibilityState();

  // info 停止主线程健康检查
  stopWallpaperHealthCheck();

  // info 停止 MonitorManager 统一调度
  monitorManager.stop();

  // info 开启软件关于乐享壁纸开关
  ElectronControlModel.update({
    isOpenVideoWallPaper: false,
  });

  // info 关闭后同步播放状态
  DesktopVideoPlayControl.update({
    playStatus: DesktopPlayKeys.Play,
  });

  clearThumbarMenus();
  const cacheList = [...WallpaperWindows];
  setWallpaperWindows([]);
  callback?.();

  // info 强制销毁所有壁纸窗口
  safeCloseWindows(cacheList);

  // info 兜底：延迟再次检查并销毁未关闭的窗口
  setTimeout(() => {
    cacheList.forEach((item) => {
      if (item && !item.isDestroyed()) {
        detachWallpaperWindow(item);
        try {
          item.destroy();
        } catch {
          // 忽略
        }
      }
    });
  }, 500);
}

// info 游戏模式时暂时隐藏壁纸窗口用于节约性能
export function hideWallpaperWindowByMonitor(displayIndex?: number): void {
  // info 取消可能进行中的错峰恢复，避免关闭后继续显示或恢复播放
  resetWallpaperVisibilityState();
  if (typeof displayIndex === 'number') {
    const win = WallpaperWindows[displayIndex];
    if (win && !win.isDestroyed()) {
      detachWallpaperWindow(win);
      win.destroy();
    }
    WallpaperWindows[displayIndex] = undefined as unknown as BrowserWindow;
    const anyAlive = WallpaperWindows.some((w) => w && !w.isDestroyed());
    if (!anyAlive) {
      DesktopVideoPlayControl.update({ playStatus: DesktopPlayKeys.Pause });
      clearThumbarMenus();
      // info 通知壁纸页面暂停视频播放
      VideoPlayOrPause(DesktopPlayKeys.Pause);
    }
    return;
  }
  DesktopVideoPlayControl.update({ playStatus: DesktopPlayKeys.Pause });
  clearThumbarMenus();
  // info 通知壁纸页面暂停视频播放
  VideoPlayOrPause(DesktopPlayKeys.Pause);
  const cacheList = [...WallpaperWindows];
  setWallpaperWindows([]);
  safeCloseWindows(cacheList);
}

// info 用户启动应用进行检查是否需要打开壁纸窗口
export async function openDesktopWindowForMonitor(displayIndex?: number) {
  const isOpenVideoWallPaper = await ElectronControlModel.query(
    ElectronControlKey.IsOpenVideoWallPaper,
  );
  if (!isOpenVideoWallPaper) return;
  if (typeof displayIndex !== 'number') {
    const anyAlive = WallpaperWindows.some((w) => w && !w.isDestroyed());
    if (!anyAlive) {
      await openDesktopWindow();
    }
    return;
  }
  const existing = WallpaperWindows[displayIndex];
  if (existing && !existing.isDestroyed()) return;
  const data = await DesktopWallpaper.queryWallpaper({ page: 1, pageSize: 20 });
  if (data.total === 0) {
    sendNotification({
      title: '壁纸窗口无法开启!',
      body: '请在乐享壁纸内,配置壁纸后开启',
    });
    return;
  }
  const displays = screen.getAllDisplays();
  const positions = calculateWindowPositions(displays);
  const display = displays[displayIndex];
  const position = positions[displayIndex] as DisplayPosition;
  if (!display || !position) return;
  const wallpaperId = createWallpaperDisplayId(display);
  const legacyWallpaperId = createLegacyWallpaperDisplayId(displayIndex);
  const control = DesktopVideoPlayControl.query();
  const nextControl = migrateLegacyWallpaperControl(
    control,
    wallpaperId,
    legacyWallpaperId,
  );
  const nextWallpaperIds = [...(nextControl.wallpaperIds || [])];
  nextWallpaperIds[displayIndex] = wallpaperId;
  DesktopVideoPlayControl.update({
    ...nextControl,
    wallpaperIds: nextWallpaperIds,
  });
  // info 读取壁纸主题风格配置
  const attachConfigForMonitor = queryAttachConfig();
  const wallpaperPatternForMonitor = attachConfigForMonitor.wallpaperPattern;
  const wallWindow = await createDesktopWindow({
    index: displayIndex,
    xDip: position?.xDip as number,
    yDip: position?.yDip as number,
    xPhys: position?.xPhys as number,
    yPhys: position?.yPhys as number,
    display,
    src: `${WallpaperPath}&wallpaperId=${wallpaperId}&pattern=${wallpaperPatternForMonitor}`,
    preloadSrc: PreloadPath,
    attachConfig: attachConfigForMonitor,
  });
  WallpaperWindows[displayIndex] = wallWindow;
}

// info 尝试复用现有壁纸窗口并重新附加到显示器
async function tryReuseWallpaperWindows(): Promise<boolean> {
  const displays = screen.getAllDisplays();
  if (displays.length === 0) return false;

  const attachConfig = queryAttachConfig();
  const positions = calculateWindowPositions(displays);
  const wallpaperPattern = attachConfig.wallpaperPattern;
  const nextWindows: BrowserWindow[] = [];
  let nextControl = DesktopVideoPlayControl.query();
  const wallpaperIds = displays.map((display, index) => {
    const wallpaperId = createWallpaperDisplayId(display);
    const legacyWallpaperId = createLegacyWallpaperDisplayId(index);
    nextControl = migrateLegacyWallpaperControl(
      nextControl,
      wallpaperId,
      legacyWallpaperId,
    );
    return wallpaperId;
  });

  DesktopVideoPlayControl.update({
    ...nextControl,
    wallpaperIds,
  });

  for (const [index, display] of displays.entries()) {
    const position = positions[index];
    const existing = WallpaperWindows[index];

    if (!existing || existing.isDestroyed()) {
      await openDesktopWindowForMonitor(index);
      const created = WallpaperWindows[index];
      if (!created || created.isDestroyed()) return false;
      nextWindows[index] = created;
      continue;
    }

    try {
      const web = getNative() as WebNative;
      if (typeof web.detach === 'function') {
        web.detach(existing.getNativeWindowHandle());
      }
      const wallpaperId = createWallpaperDisplayId(display);
      existing.setContentBounds(display.bounds);
      await existing.loadURL(
        `${WallpaperPath}&wallpaperId=${wallpaperId}&pattern=${wallpaperPattern}`,
      );
      attachWallpaperWindow(
        existing,
        display,
        attachConfig,
        position?.xPhys as number,
        position?.yPhys as number,
      );

      existing.showInactive();
      nextWindows[index] = existing;
    } catch (error) {
      debugLogger.log('error', error);
      return false;
    }
  }

  WallpaperWindows.slice(displays.length).forEach((item) => {
    if (item && !item.isDestroyed()) {
      detachWallpaperWindow(item);
      item.destroy();
    }
  });

  setWallpaperWindows(nextWindows);

  return true;
}

// info 显示器变化时优先复用窗口，失败时回退到关闭重建
export async function autoAdjustWindow(): Promise<void> {
  // info 防重入：避免显示器快速变化时重复触发关闭→重建
  if (getIsAdjusting()) return;

  const isOpenVideoWallPaper = await ElectronControlModel.query(
    ElectronControlKey.IsOpenVideoWallPaper,
  );

  if (isOpenVideoWallPaper && WallpaperWindows.length > 0) {
    setIsAdjusting(true);
    try {
      debugLogger.info('[Wallpaper] 显示器配置变化，尝试复用壁纸窗口');
      const reused = await tryReuseWallpaperWindows();
      if (reused) {
        debugLogger.info('[Wallpaper] 壁纸窗口复用调整完成');
        return;
      }
      debugLogger.info('[Wallpaper] 壁纸窗口复用失败，关闭并重建');
      closeWallpaper(() => {
        setTimeout(() => {
          setIsAdjusting(true);
          openDesktopWindow().finally(() => {
            setIsAdjusting(false);
          });
        }, 2000);
      });
      return;
    } finally {
      setIsAdjusting(false);
    }
  }
}
