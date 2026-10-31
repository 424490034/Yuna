// info 桌宠点击气泡跳转 ide 会话：定位/聚焦 ide 宿主窗口并向 ide 渲染层广播目标线程
// info 窗口识别走经典集合（routerWin/ide/win）+ 兜底扫描（BrowserWindow.getAllWindows + 页面地址特征）
// info 新开窗口场景：复用单例开窗入口，待页面就绪后广播（订阅时序由延迟重试兜底）

import { BrowserWindow } from 'electron';
import {
  broadcastToYunaWindows,
  getYunaWindowById,
  openOrFocusAsyncSurfaceWindow,
} from '../routerWin/ide/yunaAppWindow';
import { getIdeWin, openIdeWin } from '../routerWin/ide/win';

/** 跳转广播频道（ide 渲染层监听后派发 yuna-shell:focusThread） */
export const PET_FOCUS_THREAD_CHANNEL = 'pet:focus-thread';

/** 跳转结果 */
export type PetFocusThreadResult = {
  /** 是否受理成功 */
  ok: boolean;
  /** 失败原因 */
  error?: string;
};

/** 新开窗口场景的广播重试延迟（毫秒；覆盖渲染层监听器晚于首条广播注册的时序） */
const FOCUS_RETRY_DELAYS_MS = [300, 1000, 2500];

/** 判定窗口是否为 ide 宿主页面（页面地址含 packages/ide/ide.html） */
const isIdeHostWindow = (win: BrowserWindow): boolean => {
  if (win.isDestroyed()) {
    return false;
  }
  try {
    return win.webContents.getURL().includes('packages/ide/ide.html');
  } catch {
    return false;
  }
};

/** 解析聚焦目标窗口：经典集合优先，其次全窗口扫描兜底 */
const resolveIdeWindow = (): BrowserWindow | null => {
  // info 经典集合（routerWin/ide/win 维护的 ideWins）优先
  const classic = getIdeWin();
  if (classic && !classic.isDestroyed()) {
    return classic;
  }
  // info 兜底：全窗口扫描按页面地址特征识别（覆盖集合外窗口，如调试直开）
  for (const win of BrowserWindow.getAllWindows()) {
    if (isIdeHostWindow(win)) {
      return win;
    }
  }
  return null;
};

/** 聚焦窗口（最小化先还原） */
const focusWindow = (win: BrowserWindow): void => {
  if (win.isMinimized()) {
    win.restore();
  }
  win.show();
  win.focus();
};

/** 立即广播 + 延迟重试（新开窗口渲染层订阅晚于首条广播，重试保证送达） */
const broadcastFocusThread = (threadId: string, withRetry: boolean): void => {
  broadcastToYunaWindows(PET_FOCUS_THREAD_CHANNEL, { threadId });
  if (!withRetry) {
    return;
  }
  for (const delayMs of FOCUS_RETRY_DELAYS_MS) {
    setTimeout(() => {
      broadcastToYunaWindows(PET_FOCUS_THREAD_CHANNEL, { threadId });
    }, delayMs);
  }
};

/** 待广播的新开窗口场景条目 */
type PendingBroadcast = {
  /** 目标线程 id */
  threadId: string;
  /** 是否已广播（幂等标记） */
  broadcasted: boolean;
};

/**
 * 新开窗口场景：立即或待页面就绪后广播（含延迟重试）
 * @param win 新开的 ide 窗口
 * @param pending 待广播条目（内部记录幂等标记）
 */
const broadcastWhenReady = (win: BrowserWindow, pending: PendingBroadcast): void => {
  /** 执行一次广播并标记幂等 */
  const deliver = (): void => {
    if (pending.broadcasted) {
      return;
    }
    pending.broadcasted = true;
    broadcastFocusThread(pending.threadId, true);
  };
  // info 页面已完成加载：立即广播
  if (!win.webContents.isLoading()) {
    deliver();
    return;
  }
  // info 加载中：待 did-finish-load 后广播（once 幂等，错过也不影响 3s 兜底）
  win.webContents.once('did-finish-load', deliver);
  setTimeout(deliver, 3000);
};

/**
 * 桌宠跳转 ide 会话（两者结合语义）
 * 已有主窗口：聚焦主窗口并切换到目标会话
 * 无主窗口：新开主窗口承载宿主 + 独立 agent 会话弹窗（agent surface 布局窗口）定位会话
 * @param threadId 目标会话线程 id
 */
export const focusIdeThread = async (
  threadId: string,
): Promise<PetFocusThreadResult> => {
  try {
    // info 空线程 id 直接拒绝
    if (!threadId || !threadId.trim()) {
      return { ok: false, error: 'missing-threadId' };
    }
    // info 已有存活窗口：聚焦后单次广播（渲染层监听器已挂载，无需重试）
    const existing = resolveIdeWindow();
    if (existing) {
      focusWindow(existing);
      broadcastFocusThread(threadId, false);
      return { ok: true };
    }
    // info 无主窗口：先开主窗口承载宿主身份（broadcastToYunaWindows 仅广播宿主集合）
    const host = openIdeWin();
    if (!host || host.isDestroyed()) {
      return { ok: false, error: 'open-ide-window-failed' };
    }
    // info 尝试新开独立 agent 会话弹窗（失败不阻塞，主窗口兜底展示会话）
    try {
      /** 宿主 yunaWinId（写入窗口 URL query；解析失败回退主窗口兜底） */
      const hostId = readYunaWinIdFromWindow(host);
      if (hostId) {
        openOrFocusAsyncSurfaceWindow('agent', hostId);
      }
    } catch (surfaceErr) {
      // info 降级：agent 弹窗装配失败时仅记录，主窗口仍会展示目标会话
      console.warn('[petFocusThread] agent 弹窗装配失败，回退主窗口展示', surfaceErr);
    }
    broadcastWhenReady(host, { threadId, broadcasted: false });
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    };
  }
};

/** 从窗口加载地址解析 yunaWinId（URL query 键；无则空串） */
const readYunaWinIdFromWindow = (win: BrowserWindow): string => {
  try {
    const url = win.webContents.getURL();
    const match = url.match(/[?&]yunaWinId=([^&]+)/);
    return match ? decodeURIComponent(match[1]) : '';
  } catch {
    return '';
  }
};

/** 按 yunaWinId 聚焦存活 yuna 窗口（供后续按窗口定向投递扩展） */
export const focusYunaWindowByIdIfAlive = (yunaWinId: string): boolean => {
  const win = getYunaWindowById(yunaWinId);
  if (!win) {
    return false;
  }
  focusWindow(win);
  return true;
};
