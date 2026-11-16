import { HttpError } from '../errors';
import type {
  SpeedLimitAdaptivePatch,
  SpeedLimitProfile,
  SpeedLimitSchedule,
  SpeedLimitSettingsPatch,
  SpeedLimitVideoApp,
  TurtleState,
} from './types';

/** 读取可选对象字段 */
const readOptionalObject = (
  value: unknown,
  field: string,
): Record<string, unknown> | undefined => {
  if (value === undefined || value === null) {
    return undefined;
  }
  if (typeof value !== 'object' || Array.isArray(value)) {
    throw new HttpError(400, 'INVALID_SPEED_LIMIT', `${field} 必须为对象`);
  }
  return value as Record<string, unknown>;
};

/** 移除值为 undefined 的补丁字段，避免覆盖已有设置 */
const compact = <T extends object>(input: Partial<T>): Partial<T> => {
  const output: Record<string, unknown> = {};
  Object.entries(input).forEach(([key, value]) => {
    if (value !== undefined) {
      output[key] = value;
    }
  });
  return output as Partial<T>;
};

/** 读取可选布尔字段 */
const readOptionalBoolean = (
  value: unknown,
  field: string,
): boolean | undefined => {
  if (value === undefined || value === null) {
    return undefined;
  }
  if (typeof value !== 'boolean') {
    throw new HttpError(400, 'INVALID_SPEED_LIMIT', `${field} 必须为布尔值`);
  }
  return value;
};

/** 读取可选速率字段 */
const readOptionalRate = (
  value: unknown,
  field: string,
): number | undefined => {
  if (value === undefined || value === null) {
    return undefined;
  }
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
    throw new HttpError(400, 'INVALID_SPEED_LIMIT', `${field} 必须为非负数字`);
  }
  return Math.floor(value);
};

/** 读取可选时间字段 */
const readOptionalClock = (
  value: unknown,
  field: string,
): string | undefined => {
  if (value === undefined || value === null) {
    return undefined;
  }
  if (typeof value !== 'string' || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value)) {
    throw new HttpError(
      400,
      'INVALID_SPEED_LIMIT',
      `${field} 必须为 HH:mm 格式`,
    );
  }
  return value;
};

/** 读取可选星期列表 */
const readOptionalDays = (
  value: unknown,
  field: string,
): number[] | undefined => {
  if (value === undefined || value === null) {
    return undefined;
  }
  if (!Array.isArray(value)) {
    throw new HttpError(400, 'INVALID_SPEED_LIMIT', `${field} 必须为数组`);
  }
  return value.map((item) => {
    if (!Number.isInteger(item) || item < 0 || item > 6) {
      throw new HttpError(
        400,
        'INVALID_SPEED_LIMIT',
        `${field} 的元素必须为 0-6 的整数`,
      );
    }
    return item;
  });
};

/** 读取可选字符串数组 */
const readOptionalStringArray = (
  value: unknown,
  field: string,
): string[] | undefined => {
  if (value === undefined || value === null) {
    return undefined;
  }
  if (!Array.isArray(value)) {
    throw new HttpError(400, 'INVALID_SPEED_LIMIT', `${field} 必须为数组`);
  }
  return value.map((item) => {
    if (typeof item !== 'string') {
      throw new HttpError(
        400,
        'INVALID_SPEED_LIMIT',
        `${field} 的元素必须为字符串`,
      );
    }
    const trimmed = item.trim();
    if (!trimmed) {
      throw new HttpError(
        400,
        'INVALID_SPEED_LIMIT',
        `${field} 的元素不能为空`,
      );
    }
    return trimmed;
  });
};

/** 读取档位补丁 */
const readProfilePatch = (
  value: unknown,
  field: string,
): Partial<SpeedLimitProfile> | undefined => {
  const input = readOptionalObject(value, field);
  if (!input) {
    return undefined;
  }
  return compact({
    download: readOptionalRate(input.download, `${field}.download`),
    upload: readOptionalRate(input.upload, `${field}.upload`),
  });
};

/** 读取日程补丁 */
const readSchedulePatch = (
  value: unknown,
): Partial<SpeedLimitSchedule> | undefined => {
  const input = readOptionalObject(value, 'auto.schedule');
  if (!input) {
    return undefined;
  }
  return compact({
    enabled: readOptionalBoolean(input.enabled, 'auto.schedule.enabled'),
    from: readOptionalClock(input.from, 'auto.schedule.from'),
    to: readOptionalClock(input.to, 'auto.schedule.to'),
    days: readOptionalDays(input.days, 'auto.schedule.days'),
  });
};

/** 读取视频应用补丁 */
const readVideoAppPatch = (
  value: unknown,
): Partial<SpeedLimitVideoApp> | undefined => {
  const input = readOptionalObject(value, 'auto.videoApp');
  if (!input) {
    return undefined;
  }
  return compact({
    enabled: readOptionalBoolean(input.enabled, 'auto.videoApp.enabled'),
    processNames: readOptionalStringArray(
      input.processNames,
      'auto.videoApp.processNames',
    ),
  });
};

/** 读取自适应补丁，测速配置不在本轮 Headless 范围 */
const readAdaptivePatch = (
  value: unknown,
): SpeedLimitAdaptivePatch | undefined => {
  const input = readOptionalObject(value, 'auto.adaptive');
  if (!input) {
    return undefined;
  }
  return compact({
    enabled: readOptionalBoolean(input.enabled, 'auto.adaptive.enabled'),
    linkDown: readOptionalRate(input.linkDown, 'auto.adaptive.linkDown'),
    linkUp: readOptionalRate(input.linkUp, 'auto.adaptive.linkUp'),
    headroomPercent: readOptionalRate(
      input.headroomPercent,
      'auto.adaptive.headroomPercent',
    ),
  });
};

/**
 * 读取低速模式
 * @param value 原始值
 * @returns 低速模式
 */
export const readTurtle = (value: unknown): TurtleState => {
  if (value === 'off' || value === 'on' || value === 'auto') {
    return value;
  }
  throw new HttpError(
    400,
    'INVALID_SPEED_LIMIT',
    'turtle 仅支持 off/on/auto',
  );
};

/**
 * 读取限速补丁
 * @param body 请求体
 * @returns 归一化前的限速补丁
 */
export const readSpeedLimitPatch = (
  body: Record<string, unknown>,
): SpeedLimitSettingsPatch => {
  const patch: SpeedLimitSettingsPatch = {};
  if (Object.prototype.hasOwnProperty.call(body, 'base')) {
    patch.base = readProfilePatch(body.base, 'base');
  }
  if (Object.prototype.hasOwnProperty.call(body, 'alt')) {
    patch.alt = readProfilePatch(body.alt, 'alt');
  }
  if (Object.prototype.hasOwnProperty.call(body, 'turtle')) {
    patch.turtle = readTurtle(body.turtle);
  }
  if (Object.prototype.hasOwnProperty.call(body, 'auto')) {
    const auto = readOptionalObject(body.auto, 'auto');
    if (auto) {
      patch.auto = {
        schedule: readSchedulePatch(auto.schedule),
        videoApp: readVideoAppPatch(auto.videoApp),
        adaptive: readAdaptivePatch(auto.adaptive),
      };
    }
  }
  return patch;
};
