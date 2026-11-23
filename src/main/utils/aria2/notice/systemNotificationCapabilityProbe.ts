import { Notification, systemPreferences } from 'electron';
import {
  resolveSystemNotificationCapability,
  type SystemNotificationCapability,
} from './systemNotificationCapability';

/** macOS 通知设置结构（运行时可选能力） */
interface MacNotificationSettingsLike {
  /** 授权状态 */
  authorizationStatus?: unknown;
}

/** 支持读取通知设置的 systemPreferences（运行时能力探测） */
interface NotificationSettingsCapable {
  /** 读取通知设置 */
  getNotificationSettings?: () => MacNotificationSettingsLike;
}

/**
 * 读取 macOS 授权状态
 * 当前 Electron 版本未暴露该方法时返回 null，按未知降级
 * @returns 授权状态文本
 */
const readMacAuthorization = (): string | null => {
  const capable = systemPreferences as unknown as NotificationSettingsCapable;
  if (typeof capable.getNotificationSettings !== 'function') {
    return null;
  }
  try {
    const status = capable.getNotificationSettings().authorizationStatus;
    return typeof status === 'string' ? status : null;
  } catch {
    return null;
  }
};

/**
 * 探测系统通知能力
 * @returns 系统通知能力快照
 */
export const probeSystemNotificationCapability =
  (): SystemNotificationCapability =>
    resolveSystemNotificationCapability({
      platform: process.platform,
      isSupported: () => {
        try {
          return Notification.isSupported();
        } catch {
          return false;
        }
      },
      readMacAuthorization,
    });
