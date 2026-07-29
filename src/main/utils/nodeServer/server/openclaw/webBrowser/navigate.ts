import type { LogicFuncProps } from '../../../router';
import { normalizeWebBrowserTopLevelUrl, WEB_BROWSER_INITIAL_URL } from '../../../../../../shared/openclaw/web-browser';

/** 导航到指定 URL（顶层导航，由渲染进程 <webview> 标签直接处理） */
export default async function ({ requestBody }: LogicFuncProps<Record<string, unknown>, unknown>) {
  const { url } = (requestBody.body || requestBody) as { url?: string };
  const targetUrl = normalizeWebBrowserTopLevelUrl(url || WEB_BROWSER_INITIAL_URL);
  // Guest webview navigation is handled by the renderer <webview> tag directly
  return { success: true, url: targetUrl };
}