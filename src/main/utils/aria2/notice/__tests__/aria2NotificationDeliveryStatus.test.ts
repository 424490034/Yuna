import {
  createAria2NotificationDeliveryTracker,
  sanitizeNotificationFailureReason,
  type Aria2NotificationDeliveryEvent,
} from '../aria2NotificationDeliveryStatus';

/** 构造投递事件 */
const makeEvent = (
  overrides: Partial<Aria2NotificationDeliveryEvent> = {},
): Aria2NotificationDeliveryEvent => ({
  outcome: 'failed',
  reasonCode: 'show-failed',
  reason: '通知窗展示失败',
  at: 1000,
  ...overrides,
});

describe('系统通知投递状态', () => {
  it('分别保留最近一次成功、静默与失败事件', () => {
    const tracker = createAria2NotificationDeliveryTracker();
    tracker.record(makeEvent({ outcome: 'delivered', reasonCode: 'delivered', at: 1 }));
    tracker.record(
      makeEvent({ outcome: 'suppressed', reasonCode: 'quiet-hours', at: 2 }),
    );
    tracker.record(makeEvent({ at: 3 }));
    const snapshot = tracker.snapshot();
    expect(snapshot.lastDelivered?.at).toBe(1);
    expect(snapshot.lastSuppressed?.reasonCode).toBe('quiet-hours');
    expect(snapshot.lastFailure?.at).toBe(3);
  });

  it('清空后不再保留旧事件', () => {
    const tracker = createAria2NotificationDeliveryTracker();
    tracker.record(makeEvent());
    tracker.reset();
    expect(tracker.snapshot()).toEqual({
      lastDelivered: null,
      lastSuppressed: null,
      lastFailure: null,
    });
  });

  it('失败原因隐藏链接、路径与凭据片段', () => {
    const reason = sanitizeNotificationFailureReason(
      '加载失败 https://internal.example/a?token=abc D:\\secret\\file.txt ' +
        'Authorization: Bearer top-secret',
    );
    expect(reason).not.toContain('internal.example');
    expect(reason).not.toContain('secret\\file');
    expect(reason).not.toContain('top-secret');
    expect(reason).toContain('[链接已隐藏]');
    expect(reason).toContain('[路径已隐藏]');
  });

  it('失败原因为空时返回兜底文案', () => {
    expect(sanitizeNotificationFailureReason(null)).toBe('未提供错误详情');
  });
});
