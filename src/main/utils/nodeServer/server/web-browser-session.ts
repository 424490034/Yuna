import { session, app } from 'electron';
import {
  WEB_BROWSER_PARTITION,
  WEB_BROWSER_USER_AGENT,
} from '../../../../shared/openclaw/web-browser';

/**
 * 配置 Web Browser 专用的独立 session 分区。
 * 使用持久化分区 'persist:openclaw-web-browser'，确保 Cookie 和缓存持久化。
 */
export function configureWebBrowserSession(): Electron.Session {
  const webSession = session.fromPartition(WEB_BROWSER_PARTITION);

  // 设置 User-Agent
  webSession.setUserAgent(WEB_BROWSER_USER_AGENT);

  // 权限策略：仅允许剪贴板读写，拒绝地理位置等敏感权限
  webSession.setPermissionRequestHandler((_webContents, permission, callback) => {
    const allowed = ['clipboard-read', 'clipboard-sanitized-write'];
    if (allowed.includes(permission)) {
      callback(true);
    } else if (permission === 'geolocation') {
      callback(false);
    } else {
      callback(false);
    }
  });

  // 设置下载路径到系统默认下载目录
  webSession.setDownloadPath(app.getPath('downloads'));

  return webSession;
}