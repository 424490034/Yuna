// info 浏览器命令窗口生命周期绑定：销毁、导航与渲染进程崩溃时清理该窗口待回执命令
// info 仅在存在 pending 时持有窗口引用，回执结束或窗口失效后立即解绑

import type { BrowserWindow, WebContents } from 'electron';
import {
  createBrowserCommandError,
  type BrowserCommandPendingRegistry,
} from './browserCommandPending';

/** 窗口清理绑定 */
interface BrowserWindowBinding {
  /** webContents id */
  webContentsId: number;
  /** 窗口引用 */
  window: BrowserWindow;
  /** 渲染层 webContents */
  webContents: WebContents;
  /** 解绑监听 */
  detach: () => void;
}

/** hostKey → 窗口清理绑定 */
const windowBindings = new Map<string, BrowserWindowBinding>();

/** 绑定参数 */
export interface AttachBrowserWindowCleanupInput {
  /** 宿主 key */
  hostKey: string;
  /** 目标窗口 */
  target: { window: BrowserWindow; webContents: WebContents };
  /** 待回执登记表 */
  pending: BrowserCommandPendingRegistry;
}

/** 绑定窗口生命周期监听 */
export function attachBrowserWindowCleanup(input: AttachBrowserWindowCleanupInput): void {
  const { hostKey, target, pending } = input;
  const existing = windowBindings.get(hostKey);
  if (existing && existing.webContentsId === target.webContents.id) {
    return;
  }
  existing?.detach();

  const { window: win, webContents: wc } = target;
  let binding: BrowserWindowBinding | null = null;

  /** 解绑监听 */
  const detach = (): void => {
    if (binding && windowBindings.get(hostKey) !== binding) {
      return;
    }
    windowBindings.delete(hostKey);
    wc.removeListener('destroyed', onDestroyed);
    wc.removeListener('render-process-gone', onRenderGone);
    wc.removeListener('did-start-navigation', onNavigate);
    win.removeListener('closed', onDestroyed);
  };

  /** 窗口失效清理 */
  const onLost = (detail?: string): void => {
    pending.rejectHost(hostKey, createBrowserCommandError('window-destroyed', detail));
    detach();
  };

  /** webContents 销毁 */
  const onDestroyed = (): void => onLost();

  /** 渲染进程崩溃 */
  const onRenderGone = (): void => onLost('browser-render-process-gone');

  /** 主框架开始导航（宿主页面重载后旧回执不会再来） */
  const onNavigate = (
    _event: Electron.Event<Electron.WebContentsDidStartNavigationEventParams>,
    _url: string,
    _isInPlace: boolean,
    isMainFrame: boolean,
  ): void => {
    if (isMainFrame) {
      onLost('browser-window-navigated');
    }
  };

  wc.once('destroyed', onDestroyed);
  wc.on('render-process-gone', onRenderGone);
  wc.on('did-start-navigation', onNavigate);
  win.once('closed', onDestroyed);

  binding = {
    webContentsId: wc.id,
    window: win,
    webContents: wc,
    detach,
  };
  windowBindings.set(hostKey, binding);
}

/** 无待回执时解绑窗口监听，避免长期持有窗口引用 */
export function detachBrowserWindowIfIdle(
  hostKey: string,
  pending: BrowserCommandPendingRegistry,
): void {
  if (pending.hasHostPending(hostKey)) {
    return;
  }
  windowBindings.get(hostKey)?.detach();
}

/** 退出清理：解绑全部窗口监听 */
export function disposeBrowserWindowBindings(): void {
  for (const binding of [...windowBindings.values()]) {
    binding.detach();
  }
  windowBindings.clear();
}
