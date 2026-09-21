import { BrowserWindow, shell, WebContents } from 'electron';
import { NewTabRequestData, WindowOpenDisposition } from './types';

/**
 * 判断是否允许在标签页打开
 * @param url 要判断的 URL
 */
function canOpenInTab(url: string): boolean {
  if (!url || url.startsWith('javascript:')) {
    return false;
  }

  if (url === 'about:blank') {
    return true;
  }

  try {
    const parsedUrl = new URL(url);
    return ['http:', 'https:', 'about:'].includes(parsedUrl.protocol);
  } catch {
    return false;
  }
}

/**
 * 判断是否应该外部打开
 * @param url 要判断的 URL
 */
function shouldOpenExternal(url: string): boolean {
  try {
    const parsedUrl = new URL(url);
    return ['mailto:', 'tel:', 'sms:'].includes(parsedUrl.protocol);
  } catch {
    return false;
  }
}

/**
 * 获取宿主 WebContents
 * @param contents WebContents 实例
 */
function getHostWebContents(contents: WebContents): WebContents | null {
  return (
    contents.hostWebContents ||
    BrowserWindow.getFocusedWindow()?.webContents ||
    null
  );
}

/**
 * 处理 Edge 浏览器的新窗口事件
 * @param contents WebContents 实例
 * @param url 要打开的 URL
 * @param disposition 打开方式
 */
export function handleEdgeNewWindow(
  contents: WebContents,
  url: string,
  disposition: WindowOpenDisposition,
): void {
  // eslint-disable-next-line no-console
  console.log('[Edge] 新窗口请求:', url, disposition);

  if (shouldOpenExternal(url)) {
    shell.openExternal(url);
    return;
  }

  if (!canOpenInTab(url)) {
    return;
  }

  const hostWebContents = getHostWebContents(contents);
  if (!hostWebContents) {
    return;
  }

  const data: NewTabRequestData = {
    url,
    disposition,
    timestamp: Date.now(),
    sourceWebContentsId: contents.id,
  };

  hostWebContents.send('edge:new-tab-request', data);
}

/**
 * 处理控制台 WebView 的新窗口事件
 * @param url 要打开的 URL
 */
export function handleConsoleNewWindow(url: string): void {
  // eslint-disable-next-line no-console
  console.log('[Console] 新窗口请求:', url);
  shell.openExternal(url);
}
