/** 桌面通知静默时段设置 */
export interface Aria2QuietHoursSettings {
  /** 是否启用静默时段 */
  enabled: boolean;
  /** 开始时间（HH:mm） */
  start: string;
  /** 结束时间（HH:mm） */
  end: string;
}

/** 默认静默时段（关闭，跨午夜保守窗口） */
export const DEFAULT_QUIET_HOURS: Aria2QuietHoursSettings = {
  enabled: false,
  start: '23:00',
  end: '07:00',
};

/** 合法时间格式 */
const TIME_PATTERN = /^([01]\d|2[0-3]):([0-5]\d)$/;

/**
 * 归一化时间文本
 * @param value 原始值
 * @param fallback 回退值
 * @returns 合法 HH:mm 或回退值
 */
export const normalizeQuietTime = (value: unknown, fallback: string): string =>
  typeof value === 'string' && TIME_PATTERN.test(value) ? value : fallback;

/**
 * 归一化静默时段设置
 * @param raw 原始设置
 * @returns 完整静默设置
 */
export const normalizeQuietHours = (
  raw?: Partial<Record<keyof Aria2QuietHoursSettings, unknown>>,
): Aria2QuietHoursSettings => ({
  enabled: raw?.enabled === true,
  start: normalizeQuietTime(raw?.start, DEFAULT_QUIET_HOURS.start),
  end: normalizeQuietTime(raw?.end, DEFAULT_QUIET_HOURS.end),
});

/**
 * 时间文本转分钟数
 * @param value HH:mm 文本
 * @returns 分钟数，非法时返回 null
 */
export const timeToMinutes = (value: string): number | null => {
  const matched = TIME_PATTERN.exec(value);
  if (!matched) {
    return null;
  }
  return Number(matched[1]) * 60 + Number(matched[2]);
};

/**
 * 判断当前时间是否落在静默时段
 * 开始大于结束视为跨午夜；开始等于结束视为未配置窗口
 * @param settings 静默设置
 * @param now 当前时间
 * @returns 是否处于静默时段
 */
export const isWithinQuietHours = (
  settings: Aria2QuietHoursSettings,
  now: Date,
): boolean => {
  if (!settings.enabled) {
    return false;
  }
  const start = timeToMinutes(settings.start);
  const end = timeToMinutes(settings.end);
  if (start === null || end === null || start === end) {
    return false;
  }
  const current = now.getHours() * 60 + now.getMinutes();
  // 跨午夜窗口拆成两段判断，避免日期参与计算
  if (start > end) {
    return current >= start || current < end;
  }
  return current >= start && current < end;
};

/**
 * 生成静默时段可读描述
 * @param settings 静默设置
 * @returns 描述文本
 */
export const describeQuietHours = (
  settings: Aria2QuietHoursSettings,
): string => `${settings.start} - ${settings.end}`;
