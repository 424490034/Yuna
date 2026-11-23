import type { SystemNotificationCapability } from '../../../../../aria2/notice/systemNotificationCapability';
import type { Aria2QuietHoursSettings } from '../../../../../aria2/notice/aria2QuietHours';
import type { Aria2NotificationDeliverySnapshot } from '../../../../../aria2/notice/aria2NotificationDeliveryStatus';
import {
  buildSystemNotificationStatus,
  type SystemNotificationRuntimeState,
} from '../systemNotificationStatusModel';

/** 静默设置桩 */
const quietHours: Aria2QuietHoursSettings = {
  enabled: true,
  start: '23:00',
  end: '07:00',
};

/** 投递快照桩 */
const delivery: Aria2NotificationDeliverySnapshot = {
  lastDelivered: null,
  lastSuppressed: {
    outcome: 'suppressed',
    reasonCode: 'quiet-hours',
    reason: '静默时段内跳过系统弹窗',
    at: 10,
  },
  lastFailure: {
    outcome: 'failed',
    reasonCode: 'show-failed',
    reason: '通知窗展示失败',
    at: 11,
  },
};

/** 运行时状态桩 */
const runtimeState: SystemNotificationRuntimeState = {
  quietHours,
  quietActive: true,
  delivery,
};

describe('系统通知状态查询', () => {
  it('返回真实支持、授权状态与静默投递记录', () => {
    const capability: SystemNotificationCapability = {
      supported: true,
      platform: 'darwin',
      authorization: 'denied',
      authorizationSource: 'macos-settings',
      checkedAt: 99,
    };
    const result = buildSystemNotificationStatus(runtimeState, () => capability);
    expect(result.degraded).toBe(false);
    expect(result.capability?.supported).toBe(true);
    expect(result.capability?.authorization).toBe('denied');
    expect(result.quietActive).toBe(true);
    expect(result.lastSuppressed?.reasonCode).toBe('quiet-hours');
    expect(result.lastFailure?.reason).toBe('通知窗展示失败');
  });

  it('探测失败时明确降级但不丢失静默与投递记录', () => {
    const result = buildSystemNotificationStatus(runtimeState, () => {
      throw new Error('probe failed');
    });
    expect(result.degraded).toBe(true);
    expect(result.capability).toBeNull();
    expect(result.degradationReason).toContain('通知主流程不受影响');
    expect(result.quietHours).toEqual(quietHours);
    expect(result.lastFailure).not.toBeNull();
  });
});
