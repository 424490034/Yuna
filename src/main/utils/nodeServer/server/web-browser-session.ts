import {
  session,
  type BrowserWindow,
  type Session,
} from 'electron';
import {
  WEB_BROWSER_PARTITION,
  WEB_BROWSER_USER_AGENT,
  normalizeWebBrowserHtmlFileUrl,
} from '../../../../shared/openclaw/web-browser';
import type { WebBrowserGuestRegistry } from './web-browser-policy';

/** 记录已注册 will-download 监听的 session，避免重复绑定 */
const DOWNLOAD_OBSERVED_SESSIONS = new WeakSet<Session>();

export interface ConfigureWebBrowserSessionOptions {
  registry: WebBrowserGuestRegistry;
  getMainWindow: () => BrowserWindow | null;
  getLanguage?: () => Promise<string | undefined>;
}

/**
 * 配置 Web Browser 专用的独立 session 分区。
 * 启用缓存、禁用所有权限、拦截所有网络/非法主文档请求、阻止下载。
 */
export function configureWebBrowserSession(
  _options: ConfigureWebBrowserSessionOptions,
): Session {
  const browserSession = session.fromPartition(WEB_BROWSER_PARTITION, { cache: true });

  // 即使该 session 仅加载本地 HTML，也保持确定性身份标识
  browserSession.setUserAgent(WEB_BROWSER_USER_AGENT);

  // 禁用所有权限检查与请求
  browserSession.setPermissionCheckHandler(() => false);
  browserSession.setPermissionRequestHandler((_contents, _permission, callback) => {
    callback(false);
  });
  browserSession.setDevicePermissionHandler(() => false);
  browserSession.setDisplayMediaRequestHandler((_request, callback) => {
    callback({});
  });

  // 拦截所有网络请求与非法主文档加载，仅放行本地文件资源
  browserSession.webRequest.onBeforeRequest(
    { urls: ['file://*/*', 'http://*/*', 'https://*/*', 'ws://*/*', 'wss://*/*'] },
    (details, callback) => {
      const isNetworkRequest = /^(?:https?|wss?):/i.test(details.url);
      const isInvalidMainDocument = details.resourceType === 'mainFrame'
        && normalizeWebBrowserHtmlFileUrl(details.url) === null;
      callback({ cancel: isNetworkRequest || isInvalidMainDocument });
    },
  );

  // 阻止所有下载
  if (!DOWNLOAD_OBSERVED_SESSIONS.has(browserSession)) {
    DOWNLOAD_OBSERVED_SESSIONS.add(browserSession);
    browserSession.on('will-download', (event) => {
      event.preventDefault();
    });
  }

  return browserSession;
}
