/** 静默时段设置 */
export interface SilentHoursSettings {
  /** 是否启用静默时段 */
  enabled: boolean;
  /** 开始时间 HH:mm */
  start: string;
  /** 结束时间 HH:mm */
  end: string;
}

/** 通知未读策略 */
export interface NotificationUnreadPolicy {
  /** 新通知默认是否未读 */
  byDefault: boolean;
  /** 静默通知是否保留未读状态 */
  silentUnread: boolean;
}

/** 默认静默时段：关闭，22:00 至次日 07:00 */
export const DEFAULT_SILENT_HOURS: SilentHoursSettings = {
  enabled: false,
  start: '22:00',
  end: '07:00',
};

/** 默认未读策略：新通知未读，静默通知保留未读 */
export const DEFAULT_UNREAD_POLICY: NotificationUnreadPolicy = {
  byDefault: true,
  silentUnread: true,
};

/** 合法时钟文本正则 */
const CLOCK_PATTERN = /^(?:[01]\d|2[0-3]):[0-5]\d$/;

/**
 * 判断是否为合法 HH:mm 时间
 * @param value 原始值
 * @returns 是否合法
 */
export const isClockTime = (value: unknown): value is string =>
  typeof value === 'string' && CLOCK_PATTERN.test(value);

/**
 * 将 HH:mm 转为当日分钟数
 * @param value HH:mm 时间
 * @returns 当日分钟数，非法值返回 null
 */
export const parseClockMinutes = (value: string): number | null => {
  if (!isClockTime(value)) {
    return null;
  }
  const [hour, minute] = value.split(':');
  return Number(hour) * 60 + Number(minute);
};

/**
 * 判断指定时间是否处于静默时段
 * 使用服务器本地时区，区间为左闭右开；开始大于结束表示跨越午夜，
 * 开始等于结束时视为未配置静默窗口
 * @param settings 静默时段设置
 * @param now 指定时间
 * @returns 是否静默
 */
export const isWithinSilentHours = (
  settings: SilentHoursSettings,
  now: Date | number = new Date(),
): boolean => {
  if (!settings.enabled) {
    return false;
  }
  const start = parseClockMinutes(settings.start);
  const end = parseClockMinutes(settings.end);
  if (start === null || end === null || start === end) {
    return false;
  }
  const date = now instanceof Date ? now : new Date(now);
  const minutes = date.getHours() * 60 + date.getMinutes();
  return start < end
    ? minutes >= start && minutes < end
    : minutes >= start || minutes < end;
};

/**
 * 按未读策略判断新通知是否未读
 * @param policy 未读策略
 * @param silent 是否静默
 * @returns 是否未读
 */
export const isNotificationUnread = (
  policy: NotificationUnreadPolicy,
  silent: boolean,
): boolean => {
  if (!policy.byDefault) {
    return false;
  }
  if (silent && !policy.silentUnread) {
    return false;
  }
  return true;
};
