import { Request, Response } from 'express';
import { shell } from 'electron';
import { webBrowserGuestRegistry } from './web-browser-policy';
import {
  normalizeWebBrowserTopLevelUrl,
  canOpenWebBrowserExternally,
  WEB_BROWSER_INITIAL_URL,
} from '../../../../shared/openclaw/web-browser';

/**
 * 处理 Web Browser 导航请求。
 * 通过 webBrowserGuestRegistry 找到对应的 guest WebContents 并加载 URL。
 */
export async function handleWebBrowserNavigate(req: Request, res: Response): Promise<void> {
  const { tabId, url } = req.body;
  const targetUrl = normalizeWebBrowserTopLevelUrl(url || WEB_BROWSER_INITIAL_URL);
  const guest = webBrowserGuestRegistry.getGuest(tabId);
  if (guest) {
    guest.loadURL(targetUrl);
  }
  res.json({ success: true, url: targetUrl });
}

/**
 * 清除指定 tab 的 Cookie。
 */
export async function handleWebBrowserClearCookies(req: Request, res: Response): Promise<void> {
  const { tabId } = req.body;
  const guest = webBrowserGuestRegistry.getGuest(tabId);
  if (guest) {
    guest.session.clearStorageData({ storages: ['cookies'] });
  }
  res.json({ success: true });
}

/**
 * 清除指定 tab 的所有站点数据（Cookie、缓存、LocalStorage 等）。
 */
export async function handleWebBrowserClearSiteData(req: Request, res: Response): Promise<void> {
  const { tabId } = req.body;
  const guest = webBrowserGuestRegistry.getGuest(tabId);
  if (guest) {
    guest.session.clearStorageData();
    guest.session.clearCache();
  }
  res.json({ success: true });
}

/**
 * 在外部浏览器中打开 URL。
 */
export async function handleWebBrowserOpenExternal(req: Request, res: Response): Promise<void> {
  const { url } = req.body;
  if (canOpenWebBrowserExternally(url)) {
    shell.openExternal(url);
  }
  res.json({ success: true });
}