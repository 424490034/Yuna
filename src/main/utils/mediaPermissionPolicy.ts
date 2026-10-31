// info 本应用窗口媒体权限策略：仅向本应用页面放行麦克风/摄像头请求
// info 其他权限（定位、通知、MIDI 等）一律拒绝并记录调试日志，不影响 Edge 浏览器的独立会话策略

import type { Session, WebContents } from 'electron';

/** 允许的媒体类权限名 */
const ALLOWED_MEDIA_PERMISSIONS: ReadonlySet<string> = new Set(['media', 'mediaKeySystem']);

/** 本应用页面来源前缀白名单（开发服务器与本地文件） */
const APP_PAGE_ORIGIN_PREFIXES: readonly string[] = [
  'http://127.0.0.1:',
  'http://localhost:',
  'file://',
];

/** 媒体权限判定上下文 */
export interface MediaPermissionContext {
  /** Electron 权限名 */
  permission: string;
  /** 请求页面地址 */
  requestingUrl: string;
  /** webContents 是否属于本应用窗口 */
  isAppWindow: boolean;
}

/** 媒体权限策略依赖 */
export interface MediaPermissionPolicyDeps {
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

/** 判定媒体权限是否放行（纯函数） */
export const evaluateMediaPermission = (context: MediaPermissionContext): boolean => {
  if (!context.isAppWindow) {
    return false;
  }
  if (!ALLOWED_MEDIA_PERMISSIONS.has(context.permission)) {
    return false;
  }
  return isAppPageUrl(context.requestingUrl);
};

/** 构造日志文案 */
const buildDenyLog = (permission: string, requestingUrl: string): string =>
  `[media-permission] 拒绝权限 ${permission}（url=${requestingUrl}）`;

/**
 * 为会话安装媒体权限处理器（同一会话幂等）
 * 请求处理器按策略放行，macOS 首次媒体请求前申请系统麦克风授权（失败仅日志、不阻断）；
 * 检查处理器同步返回同一策略结果，供 Blink 预检与 permissions.query 使用。
 */
export const attachMediaPermissionPolicy = (
  session: Session,
  deps: MediaPermissionPolicyDeps,
): void => {
  if (configuredSessions.has(session)) {
    return;
  }
  configuredSessions.add(session);

  session.setPermissionRequestHandler((webContents, permission, callback, details) => {
    const requestingUrl = details?.requestingUrl ?? webContents.getURL();
    const allowed = evaluateMediaPermission({
      permission,
      requestingUrl,
      isAppWindow: deps.isAppWebContents(webContents),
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
        deps.logDebug(`[media-permission] 系统麦克风授权失败: ${String(error)}`);
        return false;
      })
      .then(() => callback(true));
  });

  session.setPermissionCheckHandler((webContents, permission) => {
    const requestingUrl = webContents?.getURL() ?? '';
    const allowed = evaluateMediaPermission({
      permission,
      requestingUrl,
      isAppWindow: webContents ? deps.isAppWebContents(webContents) : false,
    });
    if (!allowed) {
      deps.logDebug(buildDenyLog(permission, requestingUrl));
    }
    return allowed;
  });
};
