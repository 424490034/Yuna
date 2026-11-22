import type { SystemNotificationCapability } from '../../../../aria2/notice/systemNotificationCapability';
import type { Aria2QuietHoursSettings } from '../../../../aria2/notice/aria2QuietHours';
import type {
  Aria2NotificationDeliveryEvent,
  Aria2NotificationDeliverySnapshot,
} from '../../../../aria2/notice/aria2NotificationDeliveryStatus';

/** 系统通知运行时状态 */
export interface SystemNotificationRuntimeState {
  /** 静默时段设置 */
  quietHours: Aria2QuietHoursSettings;
  /** 当前是否处于静默时段 */
  quietActive: boolean;
  /** 最近投递结果 */
  delivery: Aria2NotificationDeliverySnapshot;
}

/** 系统通知状态响应 */
export interface SystemNotificationStatusResponse {
  /** 系统通知能力；查询失败时为 null */
  capability: SystemNotificationCapability | null;
  /** 是否已降级 */
  degraded: boolean;
  /** 降级原因（脱敏） */
  degradationReason: string | null;
  /** 静默时段设置 */
  quietHours: Aria2QuietHoursSettings;
  /** 当前是否处于静默时段 */
  quietActive: boolean;
  /** 最近一次展示失败 */
  lastFailure: Aria2NotificationDeliveryEvent | null;
  /** 最近一次被静默跳过 */
  lastSuppressed: Aria2NotificationDeliveryEvent | null;
  /** 最近一次成功展示 */
  lastDelivered: Aria2NotificationDeliveryEvent | null;
  /** 本次检查时间 */
  checkedAt: number;
}

/**
 * 组合运行时状态与能力探测结果
 * 探测异常时只降级状态展示，保留站内通知与静默记录
 * @param runtime 运行时状态
 * @param probe 能力探测函数
 * @returns 系统通知状态
 */
export const buildSystemNotificationStatus = (
  runtime: SystemNotificationRuntimeState,
  probe: () => SystemNotificationCapability,
): SystemNotificationStatusResponse => {
  const base = {
    quietHours: runtime.quietHours,
    quietActive: runtime.quietActive,
    lastFailure: runtime.delivery.lastFailure,
    lastSuppressed: runtime.delivery.lastSuppressed,
    lastDelivered: runtime.delivery.lastDelivered,
    checkedAt: Date.now(),
  };
  try {
    return {
      ...base,
      capability: probe(),
      degraded: false,
      degradationReason: null,
    };
  } catch {
    return {
      ...base,
      capability: null,
      degraded: true,
      degradationReason: '系统通知状态查询失败，通知主流程不受影响',
    };
  }
};
