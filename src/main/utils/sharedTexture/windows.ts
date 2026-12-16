/**
 * 共享纹理的呈现窗口注册表：跟踪带 preload 的产品窗口，提供当前呈现窗口解析、
 * 发送者校验以及导航/渲染进程异常/关闭时的清理通知。
 */
import { BrowserWindow } from 'electron';

/** 已登记的产品窗口集合 */
const trackedWindows = new Set<BrowserWindow>();
/** 最近获得焦点或创建的存活窗口 */
let lastActiveWindow: BrowserWindow | undefined;
/** 窗口级清理监听器集合 */
const resetListeners = new Set<() => void>();

/** 通知所有清理监听器（单次异常不阻断其余监听器） */
function notifyReset(): void {
  for (const listener of [...resetListeners]) {
    try {
      listener();
    } catch (error) {
      console.error('共享纹理窗口清理回调失败', error);
    }
  }
}

/** 注册窗口级清理回调，返回取消函数 */
export function onSharedTextureWindowReset(listener: () => void): () => void {
  resetListeners.add(listener);
  return () => {
    resetListeners.delete(listener);
  };
}

/** 登记一个产品渲染窗口并挂载生命周期监听 */
export function trackSharedTextureWindow(win: BrowserWindow): void {
  if (trackedWindows.has(win)) {
    lastActiveWindow = win;
    return;
  }
  trackedWindows.add(win);
  lastActiveWindow = win;
  win.on('focus', () => {
    if (!win.isDestroyed()) {
      lastActiveWindow = win;
    }
  });
  win.on('closed', () => {
    trackedWindows.delete(win);
    if (lastActiveWindow === win) {
      lastActiveWindow = undefined;
    }
    notifyReset();
  });
  // 仅已提交的跨文档导航会替换文档；取消或被拦截的导航不影响纹理
  win.webContents.on('did-navigate', () => {
    notifyReset();
  });
  win.webContents.on('render-process-gone', () => {
    notifyReset();
  });
}

/** 解析当前用于呈现共享纹理的窗口：优先聚焦窗口，其次最近活跃窗口，最后任一存活窗口 */
export function resolveSharedTextureWindow(): BrowserWindow | undefined {
  // 当前获得焦点的已登记窗口
  const focused = BrowserWindow.getFocusedWindow();
  if (focused !== null && trackedWindows.has(focused) && !focused.isDestroyed()) {
    lastActiveWindow = focused;
    return focused;
  }
  if (lastActiveWindow !== undefined && !lastActiveWindow.isDestroyed()) {
    return lastActiveWindow;
  }
  for (const win of trackedWindows) {
    if (!win.isDestroyed()) {
      lastActiveWindow = win;
      return win;
    }
  }
  return undefined;
}

/** 校验 IPC 发送者是否为已登记窗口的主框架 */
export function isSharedTextureSenderAllowed(
  sender: Electron.WebContents,
  senderFrame: Electron.WebFrameMain | null,
): boolean {
  if (senderFrame === null) {
    return false;
  }
  for (const win of trackedWindows) {
    if (win.isDestroyed() || win.webContents.isDestroyed()) {
      continue;
    }
    if (win.webContents === sender && win.webContents.mainFrame === senderFrame) {
      return true;
    }
  }
  return false;
}
