import { session, dialog, BrowserWindow } from 'electron';
import {
  WEB_BROWSER_PARTITION,
  WEB_BROWSER_USER_AGENT,
} from '../../../../shared/openclaw/web-browser';
import type { WebBrowserGuestRegistry } from './web-browser-policy';

const CLIPBOARD_PERMISSIONS = new Set([
  'clipboard-read',
  'clipboard-sanitized-write',
  'deprecated-sync-clipboard-read',
]);

const DOWNLOAD_OBSERVED_SESSIONS = new WeakSet<Electron.Session>();

export interface ConfigureWebBrowserSessionOptions {
  registry: WebBrowserGuestRegistry;
  getMainWindow: () => BrowserWindow | null;
  showMessageBox?: (
    window: BrowserWindow,
    options: Electron.MessageBoxOptions,
  ) => Promise<Electron.MessageBoxReturnValue>;
}

/**
 * 配置 Web Browser 专用的独立 session 分区。
 * 启用缓存、权限管理、下载监听。
 */
export function configureWebBrowserSession(
  options: ConfigureWebBrowserSessionOptions,
): Electron.Session {
  const { registry } = options;
  const showMessageBox = options.showMessageBox
    ?? ((window: BrowserWindow, messageOptions: Electron.MessageBoxOptions) => dialog.showMessageBox(window, messageOptions));
  const browserSession = session.fromPartition(WEB_BROWSER_PARTITION, { cache: true });

  // 固定 macOS UA 确保跨平台网站兼容性
  browserSession.setUserAgent(WEB_BROWSER_USER_AGENT);

  // 剪贴板权限预检
  browserSession.setPermissionCheckHandler((_contents, permission) => (
    CLIPBOARD_PERMISSIONS.has(permission)
  ));

  // 权限请求处理
  browserSession.setPermissionRequestHandler((contents, permission, callback, details) => {
    let callbackCalled = false;
    const respond = (allowed: boolean): void => {
      if (callbackCalled) return;
      callbackCalled = true;
      callback(allowed);
    };

    // 剪贴板权限直接允许
    if (CLIPBOARD_PERMISSIONS.has(permission)) {
      respond(true);
      return;
    }

    // 地理位置拒绝
    if (permission === 'geolocation') {
      respond(false);
      return;
    }

    // 媒体权限需要原生对话框确认
    if (permission !== 'media' || !registry.owns(contents)) {
      respond(false);
      return;
    }

    const mediaDetails = details as Electron.MediaAccessPermissionRequest;
    const mediaTypes = new Set(mediaDetails.mediaTypes ?? []);
    const requestsCamera = mediaTypes.has('video');
    const requestsMicrophone = mediaTypes.has('audio');
    if (!requestsCamera && !requestsMicrophone) {
      respond(false);
      return;
    }

    const mainWindow = options.getMainWindow();
    if (!mainWindow) {
      respond(false);
      return;
    }

    void (async () => {
      try {
        const capability = requestsCamera && requestsMicrophone
          ? '摄像头和麦克风'
          : requestsCamera
            ? '摄像头'
            : '麦克风';
        const origin = mediaDetails.securityOrigin || mediaDetails.requestingUrl;

        if (!registry.owns(contents)) {
          respond(false);
          return;
        }

        const result = await showMessageBox(mainWindow, {
          type: 'question',
          title: 'Web Browser 权限请求',
          message: `${origin} 请求访问您的${capability}`,
          buttons: ['允许', '拒绝'],
          defaultId: 0,
          cancelId: 1,
          noLink: true,
        });
        respond(result.response === 0 && registry.owns(contents));
      } catch (error) {
        console.warn('[WebBrowser] Native media permission dialog failed:', error);
        respond(false);
      }
    })();
  });

  // 下载监听：记录中断事件
  if (!DOWNLOAD_OBSERVED_SESSIONS.has(browserSession)) {
    DOWNLOAD_OBSERVED_SESSIONS.add(browserSession);
    browserSession.on('will-download', (_event, item) => {
      item.once('done', (_doneEvent, state) => {
        if (state === 'interrupted') {
          console.warn('[WebBrowser] Download interrupted');
        }
      });
    });
  }

  return browserSession;
}