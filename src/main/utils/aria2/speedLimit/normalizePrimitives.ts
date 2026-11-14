import { DEFAULT_SCHEDULE } from './defaults';
import type {
  SpeedLimitProfile,
  SpeedLimitSchedule,
  SpeedLimitVideoApp,
  TurtleState,
} from './types';

/** 时间格式 */
const CLOCK_PATTERN = /^(?:[01]\d|2[0-3]):[0-5]\d$/;

/**
 * 归一化字节速率
 * @param value 原始值
 * @param fallback 回退值
 * @returns 非负整数
 */
export const normalizeRate = (value: unknown, fallback: number): number => {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed < 0) {
    return fallback;
  }
  return Math.min(Math.floor(parsed), Number.MAX_SAFE_INTEGER);
};

/**
 * 归一化档位
 * @param raw 原始档位
 * @param fallback 回退档位
 * @returns 档位
 */
export const normalizeProfile = (
  raw: unknown,
  fallback: SpeedLimitProfile,
): SpeedLimitProfile => {
  const input =
    raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  return {
    download: normalizeRate(input.download, fallback.download),
    upload: normalizeRate(input.upload, fallback.upload),
  };
};

/**
 * 归一化时间
 * @param value 原始时间
 * @param fallback 回退时间
 * @returns HH:mm
 */
export const normalizeClock = (value: unknown, fallback: string): string => {
  const text = String(value ?? '').trim();
  return CLOCK_PATTERN.test(text) ? text : fallback;
};

/**
 * 归一化星期列表
 * @param value 原始列表
 * @returns 去重排序后的星期
 */
const normalizeDays = (value: unknown): number[] => {
  if (!Array.isArray(value)) {
    return [];
  }
  const days = new Set<number>();
  value.forEach((item) => {
    const day = Number(item);
    if (Number.isInteger(day) && day >= 0 && day <= 6) {
      days.add(day);
    }
  });
  return [...days].sort((left, right) => left - right);
};

/**
 * 归一化日程
 * @param raw 原始日程
 * @returns 日程
 */
export const normalizeSchedule = (raw: unknown): SpeedLimitSchedule => {
  const input =
    raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  return {
    enabled: typeof input.enabled === 'boolean' ? input.enabled : false,
    from: normalizeClock(input.from, DEFAULT_SCHEDULE.from),
    to: normalizeClock(input.to, DEFAULT_SCHEDULE.to),
    days: normalizeDays(input.days),
  };
};

/**
 * 归一化视频应用配置
 * @param raw 原始配置
 * @returns 视频应用配置
 */
export const normalizeVideoApp = (raw: unknown): SpeedLimitVideoApp => {
  const input =
    raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const processNames = Array.isArray(input.processNames)
    ? input.processNames
        .map((item) => String(item).trim())
        .filter((item) => item.length > 0)
        .slice(0, 32)
    : [];
  return {
    enabled: typeof input.enabled === 'boolean' ? input.enabled : false,
    processNames,
  };
};

/**
 * 归一化低速模式
 * @param value 原始值
 * @returns 低速模式
 */
export const normalizeTurtle = (value: unknown): TurtleState =>
  value === 'on' || value === 'auto' ? value : 'off';
