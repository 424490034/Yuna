/** 系统通知投递结果 */
export type Aria2NotificationDeliveryOutcome =
  | 'delivered'
  | 'suppressed'
  | 'failed';

/** 系统通知投递原因码（批量成功时用 batch:N 携带批内条数） */
export type Aria2NotificationDeliveryReasonCode =
  | 'delivered'
  | `batch:${number}`
  | 'preference-disabled'
  | 'quiet-hours'
  | 'show-failed';

/** 系统通知投递事件 */
export interface Aria2NotificationDeliveryEvent {
  /** 投递结果 */
  outcome: Aria2NotificationDeliveryOutcome;
  /** 原因码 */
  reasonCode: Aria2NotificationDeliveryReasonCode;
  /** 脱敏原因 */
  reason: string;
  /** 发生时间 */
  at: number;
}

/** 系统通知投递快照 */
export interface Aria2NotificationDeliverySnapshot {
  /** 最近一次成功展示 */
  lastDelivered: Aria2NotificationDeliveryEvent | null;
  /** 最近一次被静默跳过 */
  lastSuppressed: Aria2NotificationDeliveryEvent | null;
  /** 最近一次展示失败 */
  lastFailure: Aria2NotificationDeliveryEvent | null;
}

/** 系统通知投递记录器 */
export interface Aria2NotificationDeliveryTracker {
  /** 记录一次投递结果 */
  record: (event: Aria2NotificationDeliveryEvent) => void;
  /** 读取当前快照 */
  snapshot: () => Aria2NotificationDeliverySnapshot;
  /** 清空记录 */
  reset: () => void;
}

/** 脱敏原因最大长度 */
const MAX_REASON_LENGTH = 160;

/**
 * 脱敏通知失败原因
 * 隐藏链接、路径与凭据片段，限制长度避免撑破状态面板
 * @param error 原始错误
 * @returns 可展示的脱敏原因
 */
export const sanitizeNotificationFailureReason = (error: unknown): string => {
  const raw =
    typeof error === 'string'
      ? error
      : error instanceof Error
        ? error.message
        : '';
  const text = raw.trim() || '未提供错误详情';
  const sanitized = text
    .replace(/https?:\/\/\S+/gi, '[链接已隐藏]')
    .replace(/[A-Za-z]:\\[^\s"'<>]+/g, '[路径已隐藏]')
    .replace(/\/(?:[\w.-]+\/)+[\w.-]*/g, '[路径已隐藏]')
    .replace(/\bbearer\s+\S+/gi, 'Bearer [已隐藏]')
    .replace(
      /(token|secret|password|cookie|authorization)\s*[:=]\s*\S+/gi,
      '$1=[已隐藏]',
    )
    .replace(/\s+/g, ' ')
    .trim();
  if (sanitized.length <= MAX_REASON_LENGTH) {
    return sanitized;
  }
  return `${sanitized.slice(0, MAX_REASON_LENGTH)}…`;
};

/**
 * 创建系统通知投递记录器
 * @returns 记录器实例
 */
export const createAria2NotificationDeliveryTracker =
  (): Aria2NotificationDeliveryTracker => {
    /** 最近一次投递快照 */
    let state: Aria2NotificationDeliverySnapshot = {
      lastDelivered: null,
      lastSuppressed: null,
      lastFailure: null,
    };

    return {
      record: (event) => {
        // 每次只保留对应结果的最新一条，展示端只关心最近原因
        if (event.outcome === 'delivered') {
          state = { ...state, lastDelivered: event };
          return;
        }
        if (event.outcome === 'suppressed') {
          state = { ...state, lastSuppressed: event };
          return;
        }
        state = { ...state, lastFailure: event };
      },
      snapshot: () => ({ ...state }),
      reset: () => {
        state = {
          lastDelivered: null,
          lastSuppressed: null,
          lastFailure: null,
        };
      },
    };
  };
