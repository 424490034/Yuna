import { HttpError } from '../errors';
import {
  DEFAULT_TUNING_SETTINGS,
  FILE_ALLOCATION_MODES,
  TUNING_BOUNDS,
} from './defaults';
import type {
  FileAllocationMode,
  NumericTuningField,
  TuningSettings,
} from './types';

/** 判断是否为普通对象 */
const isRecord = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === 'object' && !Array.isArray(value);

/** 判断对象是否显式包含字段 */
const hasOwn = (value: Record<string, unknown>, key: string): boolean =>
  Object.prototype.hasOwnProperty.call(value, key);

/**
 * 校验单个数值字段
 * @param field 字段名
 * @param value 原始值
 * @returns 合法数值
 */
const normalizeNumber = (
  field: NumericTuningField,
  value: unknown,
): number => {
  const bounds = TUNING_BOUNDS[field];
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new HttpError(400, 'INVALID_TUNING', `${field} 必须为数字`);
  }
  if (bounds.integer && !Number.isInteger(value)) {
    throw new HttpError(400, 'INVALID_TUNING', `${field} 必须为整数`);
  }
  if (value < bounds.min || value > bounds.max) {
    throw new HttpError(
      400,
      'INVALID_TUNING',
      `${field} 必须位于 ${bounds.min} 到 ${bounds.max} 之间`,
    );
  }
  return value;
};

/**
 * 校验文件分配模式
 * @param value 原始值
 * @returns 合法模式
 */
const normalizeFileAllocation = (value: unknown): FileAllocationMode => {
  if (typeof value !== 'string' || !FILE_ALLOCATION_MODES.has(value)) {
    throw new HttpError(
      400,
      'INVALID_TUNING',
      'fileAllocation 仅支持 none/prealloc/trunc/falloc',
    );
  }
  return value as FileAllocationMode;
};

/**
 * 校验调优参数补丁，仅处理显式提交的字段
 * @param raw 原始补丁
 * @returns 归一化补丁
 */
export const normalizeTuningPatch = (
  raw: unknown,
): Partial<TuningSettings> => {
  if (raw === undefined || raw === null) {
    return {};
  }
  if (!isRecord(raw)) {
    throw new HttpError(400, 'INVALID_TUNING', 'tuning 必须为对象');
  }
  const patch: Partial<TuningSettings> = {};
  const numericFields = Object.keys(TUNING_BOUNDS) as NumericTuningField[];
  for (const field of numericFields) {
    if (hasOwn(raw, field)) {
      patch[field] = normalizeNumber(field, raw[field]);
    }
  }
  if (hasOwn(raw, 'fileAllocation')) {
    patch.fileAllocation = normalizeFileAllocation(raw.fileAllocation);
  }
  return patch;
};

/**
 * 校验并补全调优设置，缺失字段回退 aria2 默认值
 * @param raw 原始设置
 * @returns 完整调优设置
 */
export const normalizeTuningSettings = (raw: unknown): TuningSettings => {
  const patch = normalizeTuningPatch(raw);
  return {
    ...DEFAULT_TUNING_SETTINGS,
    ...patch,
  };
};
