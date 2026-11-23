import type {
  SpeedLimitProfile,
  SpeedLimitSchedule,
  SpeedLimitSettings,
} from './types';

/** 生效限速上下文 */
export interface EffectiveLimitContext {
  /** 当前时间 */
  now: Date;
  /** 视频应用是否运行 */
  videoAppRunning: boolean;
}

/**
 * 取最小非零限速
 * 0 表示不限速，只有全部为 0 时才返回 0
 * @param values 限速列表
 * @returns 最小非零限速
 */
export const minCap = (values: number[]): number => {
  let min = 0;
  values.forEach((value) => {
    if (value <= 0) {
      return;
    }
    if (min === 0 || value < min) {
      min = value;
    }
  });
  return min;
};

/** HH:mm 时间格式 */
const CLOCK_PATTERN = /^(?:[01]\d|2[0-3]):[0-5]\d$/;

/**
 * 解析 HH:mm 为分钟数
 * @param value 时间文本
 * @returns 合法时返回分钟数，非法时返回 null
 */
export const parseClockMinutes = (value: string): number | null => {
  if (!CLOCK_PATTERN.test(value)) {
    return null;
  }
  const [hours, minutes] = value.split(':');
  return Number(hours) * 60 + Number(minutes);
};

/**
 * 将 HH:mm 转为分钟数
 * @param value 时间文本
 * @returns 分钟数，非法时间返回 NaN
 */
export const toMinutes = (value: string): number => {
  const parsed = parseClockMinutes(value);
  return parsed === null ? Number.NaN : parsed;
};

/**
 * 判断星期是否启用
 * @param days 启用的星期列表
 * @param day 星期
 * @returns 是否启用
 */
const isDayEnabled = (days: number[], day: number): boolean =>
  days.length === 0 || days.includes(day);

/** 日程判定选项 */
export interface ScheduleWindowOptions {
  /** IANA 时区，缺省使用系统本地时区 */
  timeZone?: string;
}

/** 本地墙钟 */
interface WallClock {
  /** 星期，0 表示周日 */
  day: number;
  /** 当天分钟数 */
  minutes: number;
}

/**
 * 读取系统本地墙钟
 * @param now 当前时刻
 * @returns 墙钟
 */
const readLocalWallClock = (now: Date): WallClock => ({
  day: now.getDay(),
  minutes: now.getHours() * 60 + now.getMinutes(),
});

/**
 * 读取指定时区墙钟，夏令时由 Intl 时区数据计算
 * @param now 当前时刻
 * @param timeZone IANA 时区
 * @returns 墙钟
 */
const readZonedWallClock = (now: Date, timeZone: string): WallClock => {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(now);
  const read = (type: Intl.DateTimeFormatPartTypes): number =>
    Number(parts.find((part) => part.type === type)?.value ?? '0');
  const day = new Date(
    Date.UTC(read('year'), read('month') - 1, read('day')),
  ).getUTCDay();
  return { day, minutes: read('hour') * 60 + read('minute') };
};

/**
 * 读取墙钟
 * @param now 当前时刻
 * @param timeZone 可选时区
 * @returns 墙钟
 */
const readWallClock = (now: Date, timeZone?: string): WallClock =>
  timeZone ? readZonedWallClock(now, timeZone) : readLocalWallClock(now);

/**
 * 判断当前时间是否处于日程窗口
 * 跨午夜时凌晨部分归属开始当天，星期过滤按开始日判断
 * @param now 当前时间
 * @param schedule 日程
 * @param options 判定选项
 * @returns 是否处于窗口
 */
export const withinWindow = (
  now: Date,
  schedule: SpeedLimitSchedule,
  options: ScheduleWindowOptions = {},
): boolean => {
  const from = toMinutes(schedule.from);
  const to = toMinutes(schedule.to);
  if (!Number.isFinite(from) || !Number.isFinite(to) || from === to) {
    return false;
  }
  const clock = readWallClock(now, options.timeZone);
  const current = clock.minutes;
  const today = clock.day;
  if (from < to) {
    return isDayEnabled(schedule.days, today) && current >= from && current < to;
  }
  if (current >= from) {
    return isDayEnabled(schedule.days, today);
  }
  if (current < to) {
    return isDayEnabled(schedule.days, (today + 6) % 7);
  }
  return false;
};

/**
 * 计算当前生效限速
 * @param settings 限速设置
 * @param context 上下文
 * @returns 生效限速
 */
export const computeEffectiveLimits = (
  settings: SpeedLimitSettings,
  context: EffectiveLimitContext,
): SpeedLimitProfile => {
  if (settings.turtle === 'off') {
    return { ...settings.base };
  }
  const lowSpeed = {
    download:
      settings.alt.download > 0 ? settings.alt.download : settings.base.download,
    upload:
      settings.alt.upload > 0 ? settings.alt.upload : settings.base.upload,
  };
  if (settings.turtle === 'on') {
    return lowSpeed;
  }
  const { schedule, videoApp, adaptive } = settings.auto;
  const altActive =
    (schedule.enabled && withinWindow(context.now, schedule)) ||
    (videoApp.enabled && context.videoAppRunning);
  const selected = altActive ? lowSpeed : settings.base;
  const downloads = [selected.download];
  const uploads = [selected.upload];
  if (adaptive.enabled) {
    downloads.push(
      Math.floor((adaptive.linkDown * adaptive.headroomPercent) / 100),
    );
    uploads.push(
      Math.floor((adaptive.linkUp * adaptive.headroomPercent) / 100),
    );
  }
  return {
    download: minCap(downloads),
    upload: minCap(uploads),
  };
};
