// info Yuna 独立浏览器 webview 的 Google 登录强拦截策略
// info 内嵌 webview 访问 Google 账号页常被 Google 嵌入式检测拒绝，强制改走系统浏览器
// info 对齐 Async googleLoginPolicy：will-navigate/will-redirect 拦截 + 3 秒冷却去重 + 通知宿主窗

import { app, shell, WebContents } from 'electron';
import { isGoogleLoginUrl } from './googleLoginHosts';

/** 通知宿主窗口的通道名（渲染层 subscribePlatformChannel 消费） */
export const GOOGLE_LOGIN_EXTERNAL_CHANNEL = 'yuna-shell:googleLoginExternal';

/** 同一 webContents 打开同一登录 URL 的冷却窗口（防重复拉起系统浏览器） */
const GOOGLE_LOGIN_OPEN_COOLDOWN_MS = 3_000;

/** webContents id → 最近一次外开记录 */
const recentGoogleLoginOpens = new Map<number, { url: string; at: number }>();

/** 判定同一 contents 短时间内重复外开同一 URL（冷却去重） */
const shouldSkipDuplicateGoogleLoginOpen = (
  contentsId: number,
  url: string,
): boolean => {
  const now = Date.now();
  const previous = recentGoogleLoginOpens.get(contentsId);
  if (previous && previous.url === url && now - previous.at < GOOGLE_LOGIN_OPEN_COOLDOWN_MS) {
    return true;
  }
  recentGoogleLoginOpens.set(contentsId, { url, at: now });
  return false;
};

/** 通知宿主窗口 Google 登录已外开（渲染层展示 notice） */
const notifyHostGoogleLoginExternal = (
  contents: WebContents,
  url: string,
  error?: string,
): void => {
  const host = contents.hostWebContents;
  if (!host || host.isDestroyed()) {
    return;
  }
  host.send(GOOGLE_LOGIN_EXTERNAL_CHANNEL, { url, error: error ?? null });
};

/** 经系统浏览器打开 Google 登录页 */
const openGoogleLoginInSystemBrowser = async (
  url: string,
  contentsId?: number,
): Promise<{ ok: true } | { ok: false; error: string }> => {
  const target = String(url ?? '').trim();
  if (!target || !isGoogleLoginUrl(target)) {
    return { ok: false, error: 'unsupported url' };
  }
  if (contentsId != null && shouldSkipDuplicateGoogleLoginOpen(contentsId, target)) {
    return { ok: true };
  }
  try {
    await shell.openExternal(target);
    return { ok: true };
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : String(error),
    };
  }
};

/** 拦截并外开（异步执行 + 通知宿主） */
const redirectWebviewGoogleLogin = (contents: WebContents, url: string): void => {
  void (async () => {
    const result = await openGoogleLoginInSystemBrowser(url, contents.id);
    notifyHostGoogleLoginExternal(contents, url, result.ok ? undefined : result.error);
  })();
};

/**
 * 判定是否拦截本次导航：仅拦截"从非登录页进入登录页"的跳转，
 * 登录流程内部的多步跳转（accounts.google.com 域内）放行，避免登录中途被打断。
 */
const shouldInterceptGoogleLoginNavigation = (
  contents: WebContents,
  targetUrl: string,
): boolean => {
  if (!isGoogleLoginUrl(targetUrl)) {
    return false;
  }
  let currentUrl = '';
  try {
    currentUrl = contents.getURL();
  } catch {
    currentUrl = '';
  }
  // 空白新 webview 直接进入登录页：拦截
  if (!currentUrl || currentUrl === 'about:blank') {
    return true;
  }
  try {
    const current = new URL(currentUrl);
    const target = new URL(targetUrl);
    // 同源跳转放行（登录流程域内跳转）
    if (current.origin === target.origin) {
      return false;
    }
  } catch {
    return true;
  }
  // 已在登录域内的后续跳转放行
  return !isGoogleLoginUrl(currentUrl);
};

/** 新窗口（setWindowOpenHandler）路径的 Google 登录处理：命中返回 handled */
export const handleGoogleLoginWindowOpen = (
  contents: WebContents,
  url: string,
): { handled: boolean } => {
  if (!isGoogleLoginUrl(url)) {
    return { handled: false };
  }
  redirectWebviewGoogleLogin(contents, url);
  return { handled: true };
};

/** app 启动时安装：webview 类型 contents 的 Google 登录导航强拦截 */
export const installGoogleLoginWebviewPolicy = (): void => {
  app.on('web-contents-created', (_event, contents) => {
    if (contents.getType() !== 'webview') {
      return;
    }

    contents.on('will-navigate', (event, url) => {
      if (!shouldInterceptGoogleLoginNavigation(contents, url)) {
        return;
      }
      event.preventDefault();
      redirectWebviewGoogleLogin(contents, url);
    });

    contents.on('will-redirect', (event, url) => {
      if (!shouldInterceptGoogleLoginNavigation(contents, url)) {
        return;
      }
      event.preventDefault();
      redirectWebviewGoogleLogin(contents, url);
    });

    contents.on('destroyed', () => {
      recentGoogleLoginOpens.delete(contents.id);
    });
  });
};
