import {
  DEFAULT_SEED_TARGET,
  SEED_TARGET_LIMITS,
  type SeedTarget,
  type SeedTargetField,
  type SeedTargetPatch,
} from './types';

/** 做种目标校验异常 */
export class SeedTargetError extends Error {
  /** 出错字段 */
  readonly field: SeedTargetField;

  constructor(field: SeedTargetField, message: string) {
    super(message);
    this.name = 'SeedTargetError';
    this.field = field;
  }
}

/**
 * 判断是否为普通对象
 * @param value 原始值
 * @returns 是否为普通对象
 */
const isRecord = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === 'object' && !Array.isArray(value);

/**
 * 校验分享率目标
 * @param value 原始值
 * @returns 合法分享率
 */
export const normalizeSeedRatio = (value: unknown): number => {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new SeedTargetError('seedRatio', '分享率目标必须为数字');
  }
  const { min, max } = SEED_TARGET_LIMITS.seedRatio;
  if (value < min || value > max) {
    throw new SeedTargetError(
      'seedRatio',
      `分享率目标必须位于 ${min} 到 ${max} 之间`,
    );
  }
  return value;
};

/**
 * 校验做种时长目标
 * @param value 原始值
 * @returns 合法做种时长（分钟）
 */
export const normalizeSeedTime = (value: unknown): number => {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new SeedTargetError('seedTime', '做种时长目标必须为数字');
  }
  if (!Number.isInteger(value)) {
    throw new SeedTargetError('seedTime', '做种时长目标必须为整数分钟');
  }
  const { min, max } = SEED_TARGET_LIMITS.seedTime;
  if (value < min || value > max) {
    throw new SeedTargetError(
      'seedTime',
      `做种时长目标必须位于 ${min} 到 ${max} 分钟之间`,
    );
  }
  return value;
};

/**
 * 校验做种目标补丁
 * @param input 原始补丁
 * @returns 规范化补丁
 */
export const normalizeSeedTargetPatch = (
  input: unknown,
): SeedTargetPatch => {
  if (!isRecord(input)) {
    throw new SeedTargetError('seedTarget', '做种目标必须为对象');
  }
  const patch: SeedTargetPatch = {};
  if (Object.prototype.hasOwnProperty.call(input, 'seedRatio')) {
    const value = input.seedRatio;
    // 显式清空按不限制处理
    patch.seedRatio = value === null ? 0 : normalizeSeedRatio(value);
  }
  if (Object.prototype.hasOwnProperty.call(input, 'seedTime')) {
    const value = input.seedTime;
    // 显式清空按不限制处理
    patch.seedTime = value === null ? 0 : normalizeSeedTime(value);
  }
  if (patch.seedRatio === undefined && patch.seedTime === undefined) {
    throw new SeedTargetError('seedTarget', '至少需要提供一个做种目标字段');
  }
  return patch;
};

/**
 * 校验完整做种目标
 * @param input 原始目标
 * @param fallback 缺省值
 * @returns 规范化目标
 */
export const normalizeSeedTarget = (
  input: unknown,
  fallback: SeedTarget = DEFAULT_SEED_TARGET,
): SeedTarget => {
  if (!isRecord(input)) {
    throw new SeedTargetError('seedTarget', '做种目标必须为对象');
  }
  return {
    seedRatio: Object.prototype.hasOwnProperty.call(input, 'seedRatio')
      ? normalizeSeedRatio(input.seedRatio)
      : fallback.seedRatio,
    seedTime: Object.prototype.hasOwnProperty.call(input, 'seedTime')
      ? normalizeSeedTime(input.seedTime)
      : fallback.seedTime,
  };
};

/**
 * 做种目标映射为 aria2 选项
 * @param target 做种目标
 * @returns aria2 选项
 */
export const buildSeedTargetOptions = (
  target: SeedTarget,
): Record<string, string> => ({
  'seed-ratio': String(normalizeSeedRatio(target.seedRatio)),
  'seed-time': String(normalizeSeedTime(target.seedTime)),
});

/**
 * 做种目标补丁映射为 aria2 选项
 * @param patch 做种目标补丁
 * @returns aria2 选项
 */
export const buildSeedTargetPatchOptions = (
  patch: SeedTargetPatch,
): Record<string, string> => {
  const options: Record<string, string> = {};
  if (patch.seedRatio !== undefined) {
    options['seed-ratio'] = String(normalizeSeedRatio(patch.seedRatio));
  }
  if (patch.seedTime !== undefined) {
    options['seed-time'] = String(normalizeSeedTime(patch.seedTime));
  }
  return options;
};

/**
 * 安全解析 aria2 做种选项
 * @param options aria2 选项
 * @param fallback 缺省值
 * @returns 做种目标
 */
export const parseSeedTargetOptions = (
  options: Record<string, unknown> | undefined,
  fallback: SeedTarget = DEFAULT_SEED_TARGET,
): SeedTarget => {
  const ratio = Number(options?.['seed-ratio']);
  const time = Number(options?.['seed-time']);
  const seedRatio =
    Number.isFinite(ratio) &&
    ratio >= SEED_TARGET_LIMITS.seedRatio.min &&
    ratio <= SEED_TARGET_LIMITS.seedRatio.max
      ? ratio
      : fallback.seedRatio;
  const seedTime =
    Number.isInteger(time) &&
    time >= SEED_TARGET_LIMITS.seedTime.min &&
    time <= SEED_TARGET_LIMITS.seedTime.max
      ? time
      : fallback.seedTime;
  return { seedRatio, seedTime };
};

/**
 * 校验选项中的做种目标字段
 * @param options 原始选项
 * @returns 规范化选项
 */
export const normalizeSeedOptionValues = (
  options: Record<string, string | string[]>,
): Record<string, string | string[]> => {
  const result: Record<string, string | string[]> = { ...options };
  if (Object.prototype.hasOwnProperty.call(options, 'seed-ratio')) {
    const value = options['seed-ratio'];
    if (typeof value !== 'string') {
      throw new SeedTargetError('seedRatio', '分享率目标必须为单个数值');
    }
    result['seed-ratio'] = String(normalizeSeedRatio(Number(value)));
  }
  if (Object.prototype.hasOwnProperty.call(options, 'seed-time')) {
    const value = options['seed-time'];
    if (typeof value !== 'string') {
      throw new SeedTargetError('seedTime', '做种时长目标必须为单个数值');
    }
    result['seed-time'] = String(normalizeSeedTime(Number(value)));
  }
  return result;
};

/**
 * 从选项提取做种目标补丁
 * @param options aria2 选项
 * @returns 存在的做种目标补丁
 */
export const pickSeedTargetPatch = (
  options: Record<string, string>,
): SeedTargetPatch => {
  const patch: SeedTargetPatch = {};
  if (Object.prototype.hasOwnProperty.call(options, 'seed-ratio')) {
    patch.seedRatio = normalizeSeedRatio(Number(options['seed-ratio']));
  }
  if (Object.prototype.hasOwnProperty.call(options, 'seed-time')) {
    patch.seedTime = normalizeSeedTime(Number(options['seed-time']));
  }
  return patch;
};

/**
 * 判断选项是否仅包含做种目标字段
 * @param options aria2 选项
 * @returns 是否仅包含做种目标字段
 */
export const hasOnlySeedTargetOptions = (
  options: Record<string, string>,
): boolean => {
  const keys = Object.keys(options);
  return (
    keys.length > 0 &&
    keys.every((key) => key === 'seed-ratio' || key === 'seed-time')
  );
};
