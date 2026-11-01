// info 桌宠右键「桌宠设置」跳转：聚焦 ide 宿主窗口并广播打开设置页指定导航
// info 复用 petFocusThread 的窗口识别与聚焦策略；渲染层经 subscribeOpenSettingsNav 既有订阅受理

import { BrowserWindow } from 'electron';
import {
  broadcastToYunaWindows,
} from '../routerWin/ide/yunaAppWindow';
import { getIdeWin, openIdeWin } from '../routerWin/ide/win';

/** 设置跳转广播频道（ide 渲染层 subscribeOpenSettingsNav 订阅） */
export const PET_OPEN_SETTINGS_CHANNEL = 'yuna-shell:openSettingsNav';

/** 桌宠设置跳转结果 */
export type PetOpenSettingsResult = {
  /** 是否受理成功 */
  ok: boolean;
  /** 失败原因 */
  error?: string;
};

/** 新开窗口场景的广播重试延迟（毫秒） */
const SETTINGS_RETRY_DELAYS_MS = [300, 1000, 2500];

/** 判定窗口是否为 ide 宿主页面（与 petFocusThread 同款特征） */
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
  const classic = getIdeWin();
  if (classic && !classic.isDestroyed()) {
    return classic;
  }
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

/** 立即广播 + 延迟重试（新开窗口渲染层订阅晚于首条广播） */
const broadcastOpenSettings = (nav: string, withRetry: boolean): void => {
  broadcastToYunaWindows(PET_OPEN_SETTINGS_CHANNEL, nav);
  if (!withRetry) {
    return;
  }
  for (const delayMs of SETTINGS_RETRY_DELAYS_MS) {
    setTimeout(() => {
      broadcastToYunaWindows(PET_OPEN_SETTINGS_CHANNEL, nav);
    }, delayMs);
  }
};

/**
 * 桌宠跳转 ide 设置页桌宠区块
 * 已有主窗口：聚焦并广播 openSettingsNav('general')
 * 无主窗口：新开主窗口后待页面就绪广播
 */
export const openIdePetSettings = async (): Promise<PetOpenSettingsResult> => {
  try {
    const existing = resolveIdeWindow();
    if (existing) {
      focusWindow(existing);
      broadcastOpenSettings('general', false);
      return { ok: true };
    }
    const host = openIdeWin();
    if (!host || host.isDestroyed()) {
      return { ok: false, error: 'open-ide-window-failed' };
    }
    /** 页面就绪后广播（did-finish-load once + 3s 兜底） */
    const deliver = (): void => {
      broadcastOpenSettings('general', true);
    };
    if (!host.webContents.isLoading()) {
      deliver();
    } else {
      host.webContents.once('did-finish-load', deliver);
      setTimeout(deliver, 3000);
    }
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    };
  }
};
