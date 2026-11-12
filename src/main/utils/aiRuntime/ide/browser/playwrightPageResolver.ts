// info 浏览器目标解析：按宿主窗口与 webview 归属定位可自动化的 WebContents
// info URL 归一化用于跨导航匹配 Playwright Page

import { webContents as electronWebContents, type WebContents } from "electron";
import { getYunaChildWindow } from "../../../routerWin/ide/yunaAppWindow";

/**
 * URL 归一化匹配键：忽略 fragment，保留其余部分（含 trailing slash 以便精确匹配）
 */
export function normalizeUrlKey(raw: string): string {
  if (!raw) {
    return "";
  }
  try {
    const u = new URL(raw);
    u.hash = "";
    return u.toString();
  } catch {
    return raw;
  }
}

/** 浏览器目标引用：宿主 key + 可选标签页 id */
export type BrowserTabRef = {
  hostKey: string;
  tabId?: string;
};

/**
 * 解析宿主 + 可选 tabId 到具体的 webview WebContents
 * 独立浏览器窗口（yunaChildWindow kind='browser'）的宿主页面内嵌 webview，
 * 枚举 type==='webview' 的 contents 并按 hostWebContents.id 过滤属于该窗口的实例
 */
export function resolveTargetWebContents(ref: BrowserTabRef): WebContents | null {
  const browserWin = getYunaChildWindow(ref.hostKey, "browser");
  if (!browserWin || browserWin.isDestroyed()) {
    return null;
  }
  const hostWcId = browserWin.webContents.id;
  const allContents = electronWebContents.getAllWebContents();
  const candidates = allContents.filter((c) => {
    if (c.isDestroyed()) {
      return false;
    }
    if (c.getType() !== "webview") {
      return false;
    }
    try {
      const host = c.hostWebContents;
      return !!host && !host.isDestroyed() && host.id === hostWcId;
    } catch {
      return false;
    }
  });
  if (candidates.length === 0) {
    return null;
  }
  if (ref.tabId) {
    // info 渲染层未把 tabId 映射到 webContents 级别；按顺序匹配是当前最佳近似
    return candidates[0] ?? null;
  }
  // info 优先选第一个非空 URL 的 webview（约定为 active tab）
  const focused = candidates.find((c) => {
    try {
      return !!c.getURL();
    } catch {
      return false;
    }
  });
  return focused ?? candidates[0] ?? null;
}
