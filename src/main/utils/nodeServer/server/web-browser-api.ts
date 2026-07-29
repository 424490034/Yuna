import { Request, Response } from 'express';
import { shell } from 'electron';
import { webBrowserGuestRegistry } from './web-browser-policy';
import {
  normalizeWebBrowserTopLevelUrl,
  canOpenWebBrowserExternally,
  WEB_BROWSER_INITIAL_URL,
} from '../../../../shared/openclaw/web-browser';

/** 校验 guest 是否存活，不存在则抛错 */
function requireLiveGuest(): Electron.WebContents {
  const guest = webBrowserGuestRegistry.current();
  if (!guest) {
    throw new Error('Web browser guest is unavailable');
  }
  return guest;
}

/** 校验 URL 是否允许导航 */
function requireAllowedUrl(url: string): string {
  const normalizedUrl = normalizeWebBrowserTopLevelUrl(url);
  if (!normalizedUrl) {
    throw new Error('Web browser URL is not allowed');
  }
  return normalizedUrl;
}

/** 判断导航错误是否为 ERR_ABORTED（快速导航时正常中断） */
function isAbortedLoad(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;
  const loadError = error as { code?: unknown; errno?: unknown };
  return loadError.code === 'ERR_ABORTED' && loadError.errno === -3;
}

/**
 * 处理 Web Browser 导航请求。
 * 校验 guest 存活和 URL 合法性，处理 ERR_ABORTED 错误。
 */
export async function handleWebBrowserNavigate(req: Request, res: Response): Promise<void> {
  try {
    const { tabId, url } = req.body;
    const guest = tabId ? webBrowserGuestRegistry.getGuest(tabId) : requireLiveGuest();
    const allowedUrl = requireAllowedUrl(url || WEB_BROWSER_INITIAL_URL);
    if (guest) {
      try {
        await guest.loadURL(allowedUrl);
      } catch (error) {
        if (!isAbortedLoad(error)) throw error;
      }
    }
    res.json({ success: true, url: allowedUrl });
  } catch (error) {
    res.status(400).json({ success: false, error: (error as Error).message });
  }
}

/**
 * 清除 Web Browser 的 Cookie。
 */
export async function handleWebBrowserClearCookies(_req: Request, res: Response): Promise<void> {
  try {
    const guest = requireLiveGuest();
    await guest.session.clearStorageData({ storages: ['cookies'] });
    res.json({ success: true });
  } catch (error) {
    res.status(400).json({ success: false, error: (error as Error).message });
  }
}

/**
 * 清除 Web Browser 的所有站点数据（Cookie、缓存、LocalStorage 等）。
 */
export async function handleWebBrowserClearSiteData(_req: Request, res: Response): Promise<void> {
  try {
    const guest = requireLiveGuest();
    await Promise.all([
      guest.session.clearCache(),
      guest.session.clearStorageData({
        storages: ['cachestorage', 'localstorage', 'indexdb', 'serviceworkers'],
      }),
    ]);
    res.json({ success: true });
  } catch (error) {
    res.status(400).json({ success: false, error: (error as Error).message });
  }
}

/**
 * 在外部浏览器中打开当前页面的 URL。
 */
export async function handleWebBrowserOpenExternal(_req: Request, res: Response): Promise<void> {
  try {
    const guest = requireLiveGuest();
    const url = guest.getURL();
    if (canOpenWebBrowserExternally(url)) {
      await shell.openExternal(url);
    }
    res.json({ success: true, url });
  } catch (error) {
    res.status(400).json({ success: false, error: (error as Error).message });
  }
}