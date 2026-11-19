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
 * 独立探测页面渲染进程是否仍在应答（不读取页面 DOM，避免与卡死读取同队列）
 * @param target 页面 webContents
 * @param timeoutMs 探测等待上限（毫秒）
 * @returns 有应答（含脚本报错）返回 true，超时或已销毁返回 false
 */
export async function probeTargetWebContents(
  target: WebContents | null,
  timeoutMs: number,
): Promise<boolean> {
  if (!target || target.isDestroyed()) {
    return false;
  }
  const budget = Math.max(1, Math.floor(timeoutMs));
  return await new Promise<boolean>((resolve) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        resolve(false);
      }
    }, budget);
    (timer as unknown as { unref?: () => void }).unref?.();
    const finish = (responsive: boolean): void => {
      if (settled) {
        return;
      }
      settled = true;
      clearTimeout(timer);
      resolve(responsive);
    };
    try {
      // info 任意脚本结算都说明渲染进程存活；只有彻底无响应才会超时
      void target
        .executeJavaScript('1', true)
        .then(
          () => finish(true),
          () => finish(true),
        );
    } catch {
      finish(false);
    }
  });
}

/** 可复用页面挑选入参 */
export interface ReusableBrowserPageInput<T extends object> {
  /** 已绑定到该 webContents 的页面（可复用已运行实例） */
  cached?: T | null;
  /** 候选页面集合 */
  pages: readonly T[];
  /** 目标 webContents 的归一化 URL（空白页时为空串） */
  targetUrl: string;
  /** 已被其他 webContents 认领的页面集合 */
  claimed: ReadonlySet<T>;
  /** 读取页面 URL（用于匹配） */
  urlOf: (page: T) => string;
  /** 页面是否已关闭 */
  isClosed: (page: T) => boolean;
}

/**
 * 挑选可复用的页面实例：优先已绑定实例，其次同 URL 未被认领实例，
 * 目标为空白页时复用唯一候选（启动器壳页 URL 与真实页面不同，仍应复用同一实例而不是重新拉起）
 * @param input 缓存、候选、目标 URL 与判活回调
 */
export function pickReusableBrowserPage<T extends object>(
  input: ReusableBrowserPageInput<T>,
): T | null {
  const cached = input.cached;
  if (cached && !input.isClosed(cached)) {
    return cached;
  }
  const candidates = input.pages.filter((page) => !input.isClosed(page));
  if (!input.targetUrl) {
    const free = candidates.filter((page) => !input.claimed.has(page));
    return free.length === 1 ? (free[0] ?? null) : null;
  }
  const free = candidates.filter((page) => !input.claimed.has(page));
  return free.find((page) => input.urlOf(page) === input.targetUrl) ?? null;
}

/**
 * 解析宿主窗口 + 可选 tabId，返回对应的 webview WebContents
 * 若无浏览器窗口（yunaChildWindow kind='browser'）或页面尚未嵌入 webview 返回 null
 * 枚举 type==='webview' 且 contents 的 hostWebContents.id 属于该窗口的实例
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
