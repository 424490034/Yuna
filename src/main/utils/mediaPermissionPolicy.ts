// info 本应用窗口权限策略：仅向本应用页面放行媒体捕获（麦克风/摄像头/屏幕）与剪贴板读写
// info 其他权限（定位、通知、MIDI 等）一律拒绝并记录调试日志，不影响 Edge 浏览器的独立会话策略

import type { Session, WebContents } from 'electron';
import { desktopCapturer } from 'electron';

/**
 * 允许的应用权限名
 * display-capture 覆盖 getDisplayMedia 与 chromeMediaSource 桌面捕获；
 * clipboard 类放行本应用页面复制/粘贴（navigator.clipboard 写入走 clipboard-sanitized-write）；
 * fullscreen 供图片/视频预览与 IDE 界面缩放的全屏请求。
 */
const ALLOWED_APP_PERMISSIONS: ReadonlySet<string> = new Set([
  'media',
  'mediaKeySystem',
  'display-capture',
  'clipboard-read',
  'clipboard-sanitized-write',
  'fullscreen',
]);

/** 本应用页面来源前缀白名单（开发服务器与本地文件） */
const APP_PAGE_ORIGIN_PREFIXES: readonly string[] = [
  'http://127.0.0.1:',
  'http://localhost:',
  'file://',
];

/** 应用权限判定上下文 */
export interface AppPermissionContext {
  /** Electron 权限名 */
  permission: string;
  /** 请求页面地址 */
  requestingUrl: string;
  /** webContents 是否属于本应用窗口 */
  isAppWindow: boolean;
}

/** 应用权限策略依赖 */
export interface AppPermissionPolicyDeps {
  /** 当前运行平台 */
  platform: NodeJS.Platform;
  /** 判定 webContents 归属本应用窗口 */
  isAppWebContents: (webContents: WebContents) => boolean;
  /** 申请系统麦克风权限（macOS 生效） */
  requestMicrophoneAccess: () => Promise<boolean>;
  /** 调试日志输出 */
  logDebug: (message: string) => void;
}

/** 已安装策略的会话集合（同一会话仅安装一次） */
const configuredSessions = new WeakSet<Session>();

/** 系统麦克风授权是否已发起（首次请求前仅发起一次） */
let microphoneAccessRequested = false;

/** 判断地址是否为本应用页面（前缀白名单匹配） */
export const isAppPageUrl = (rawUrl: string): boolean => {
  const normalized = rawUrl.trim().toLowerCase();
  return APP_PAGE_ORIGIN_PREFIXES.some((prefix) => normalized.startsWith(prefix));
};

/**
 * 判断 webContents 是否为本应用顶层窗口页面。
 * 策略仅安装在应用窗口会话上，顶层 window 即应用自身窗口（壁纸/录音/截图等非 yuna 窗口）；
 * webview 访客（如 Edge 浏览器、OAuth 内嵌页）不在此列，仍按来源白名单单独判定。
 */
export const isAppTopLevelWindow = (webContents: WebContents | null): boolean => {
  if (!webContents || typeof webContents.getType !== 'function') {
    return false;
  }
  return webContents.getType() === 'window';
};

/** 判定应用权限是否放行（纯函数） */
export const evaluateAppPermission = (context: AppPermissionContext): boolean => {
  if (!context.isAppWindow) {
    return false;
  }
  if (!ALLOWED_APP_PERMISSIONS.has(context.permission)) {
    return false;
  }
  return isAppPageUrl(context.requestingUrl);
};

/** 构造日志文案 */
const buildDenyLog = (permission: string, requestingUrl: string): string =>
  `[app-permission] 拒绝权限 ${permission}（url=${requestingUrl}）`;

/** 解析请求来源地址（requestingUrl 缺失/空串时回落 webContents 当前地址） */
const resolveRequestingUrl = (
  webContents: WebContents,
  details?: { requestingUrl?: string },
): string => details?.requestingUrl?.trim() || webContents.getURL();

/** 判定是否为应用窗口（yuna 注册窗口或应用顶层窗口） */
const isAppMediaWindow = (
  webContents: WebContents | null,
  deps: AppPermissionPolicyDeps,
): boolean => {
  if (!webContents) {
    return false;
  }
  return deps.isAppWebContents(webContents) || isAppTopLevelWindow(webContents);
};

/**
 * 安装 getDisplayMedia 捕获处理器（同一会话幂等）
 * 仅应用页面放行；默认授予首块屏幕，macOS 系统选择器可用时优先系统选择器。
 * 录制窗口在拿不到桌面捕获源 id 时会回退 getDisplayMedia，缺少该处理器会直接失败。
 */
const attachDisplayMediaHandler = (
  session: Session,
  platform: NodeJS.Platform,
  logDebug: (message: string) => void,
): void => {
  const setHandler = session.setDisplayMediaRequestHandler;
  if (typeof setHandler !== 'function') {
    return;
  }
  setHandler.call(
    session,
    (request, callback) => {
      // info Electron 类型声明未包含 null，但运行时文档允许 null 表示拒绝
      const deny = (): void => callback(null as unknown as Electron.Streams);
      if (!isAppPageUrl(request.securityOrigin ?? '')) {
        logDebug(`[app-permission] 拒绝屏幕捕获（origin=${request.securityOrigin}）`);
        deny();
        return;
      }
      void desktopCapturer
        .getSources({ types: ['screen'] })
        .then((sources) => {
          const source = sources[0];
          if (!source) {
            deny();
            return;
          }
          callback({ video: source });
        })
        .catch((error: unknown) => {
          logDebug(`[app-permission] 获取屏幕捕获源失败: ${String(error)}`);
          deny();
        });
    },
    platform === 'darwin' ? { useSystemPicker: true } : undefined,
  );
};

/**
 * 为会话安装应用权限处理器（同一会话幂等）
 * 请求处理器按策略放行，macOS 首次媒体请求前申请系统麦克风授权（失败仅日志、不阻断）；
 * 检查处理器同步返回同一策略结果，供 Blink 预检与 permissions.query 使用。
 */
export const attachMediaPermissionPolicy = (
  session: Session,
  deps: AppPermissionPolicyDeps,
): void => {
  if (configuredSessions.has(session)) {
    return;
  }
  configuredSessions.add(session);

  attachDisplayMediaHandler(session, deps.platform, deps.logDebug);

  session.setPermissionRequestHandler((webContents, permission, callback, details) => {
    const requestingUrl = resolveRequestingUrl(webContents, details);
    const allowed = evaluateAppPermission({
      permission,
      requestingUrl,
      isAppWindow: isAppMediaWindow(webContents, deps),
    });
    if (!allowed) {
      deps.logDebug(buildDenyLog(permission, requestingUrl));
      callback(false);
      return;
    }
    if (
      permission !== 'media' ||
      deps.platform !== 'darwin' ||
      microphoneAccessRequested
    ) {
      callback(true);
      return;
    }
    microphoneAccessRequested = true;
    void deps
      .requestMicrophoneAccess()
      .catch((error: unknown) => {
        deps.logDebug(`[app-permission] 系统麦克风授权失败: ${String(error)}`);
        return false;
      })
      .then(() => callback(true));
  });

  session.setPermissionCheckHandler((webContents, permission) => {
    const requestingUrl = webContents?.getURL() ?? '';
    const allowed = evaluateAppPermission({
      permission,
      requestingUrl,
      isAppWindow: isAppMediaWindow(webContents, deps),
    });
    if (!allowed) {
      deps.logDebug(buildDenyLog(permission, requestingUrl));
    }
    return allowed;
  });
};
