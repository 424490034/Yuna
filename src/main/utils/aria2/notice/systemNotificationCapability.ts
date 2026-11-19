/** 系统通知授权状态 */
export type SystemNotificationAuthorization =
  | 'authorized'
  | 'denied'
  | 'not-determined'
  | 'provisional'
  | 'unknown'
  | 'unsupported';

/** 授权状态来源 */
export type SystemNotificationAuthorizationSource =
  | 'macos-settings'
  | 'platform-unknown'
  | 'unsupported';

/** 系统通知能力快照 */
export interface SystemNotificationCapability {
  /** 系统是否支持通知 */
  supported: boolean;
  /** 当前平台 */
  platform: string;
  /** 授权状态 */
  authorization: SystemNotificationAuthorization;
  /** 授权状态来源 */
  authorizationSource: SystemNotificationAuthorizationSource;
  /** 检查时间 */
  checkedAt: number;
}

/** 系统通知能力探测依赖 */
export interface SystemNotificationCapabilityProbeDeps {
  /** 当前平台 */
  platform: string;
  /** 系统是否支持通知 */
  isSupported: () => boolean;
  /** 读取 macOS 授权状态 */
  readMacAuthorization: () => string | null;
  /** 当前时间 */
  now?: () => number;
}

/** macOS 授权状态映射 */
const MAC_AUTHORIZATION_MAP: Record<string, SystemNotificationAuthorization> = {
  authorized: 'authorized',
  denied: 'denied',
  'not-determined': 'not-determined',
  provisional: 'provisional',
  unknown: 'unknown',
};

/**
 * 归一化 macOS 授权状态
 * @param raw 原始状态
 * @returns 已知授权状态
 */
const normalizeMacAuthorization = (
  raw: string | null,
): SystemNotificationAuthorization => {
  if (!raw) {
    return 'unknown';
  }
  return MAC_AUTHORIZATION_MAP[raw] ?? 'unknown';
};

/**
 * 解析系统通知能力
 * 平台未暴露授权接口时降级为 unknown，不阻断通知主流程
 * @param deps 探测依赖
 * @returns 系统通知能力快照
 */
export const resolveSystemNotificationCapability = (
  deps: SystemNotificationCapabilityProbeDeps,
): SystemNotificationCapability => {
  const checkedAt = deps.now ? deps.now() : Date.now();
  const supported = Boolean(deps.isSupported());
  if (!supported) {
    return {
      supported: false,
      platform: deps.platform,
      authorization: 'unsupported',
      authorizationSource: 'unsupported',
      checkedAt,
    };
  }
  if (deps.platform === 'darwin') {
    return {
      supported: true,
      platform: deps.platform,
      authorization: normalizeMacAuthorization(deps.readMacAuthorization()),
      authorizationSource: 'macos-settings',
      checkedAt,
    };
  }
  return {
    supported: true,
    platform: deps.platform,
    authorization: 'unknown',
    authorizationSource: 'platform-unknown',
    checkedAt,
  };
};
