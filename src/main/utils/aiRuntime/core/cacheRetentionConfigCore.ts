/**
 * prompt-cache 保留策略配置面纯核心
 *
 * 口径：
 * - 配置值域 auto/short/long/none；auto 表示跟随端点默认，不写入显式运行时值；
 * - 运行时只认 none/short/long，配置 auto 解析为 undefined（零偏好）；
 * - task 级 per-agent 覆盖为稀疏精确名 map，null 清除低优先项（不产出键）；
 * - 非法值抛出可读错误，由设置写入层转为拒绝信息；
 * - prompt cache 决策：none 关闭断点；short/long 指定 TTL；auto/未配置回退调用方缺省。
 */

import type { CacheRetentionMode } from './types';

/** 配置值域（providers.cacheRetention 与 per-agent 覆盖同域） */
export const CACHE_RETENTION_SETTING_VALUES = ['auto', 'short', 'long', 'none'] as const;

/** 配置值类型 */
export type CacheRetentionSettingValue = (typeof CACHE_RETENTION_SETTING_VALUES)[number];

/** 判断运行时值是否为合法缓存保留配置 */
export function isCacheRetentionSettingValue(value: unknown): value is CacheRetentionSettingValue {
  return (
    typeof value === 'string' &&
    (CACHE_RETENTION_SETTING_VALUES as readonly string[]).includes(value)
  );
}

/**
 * 校验按 agent 精确名的稀疏覆盖 map。
 *
 * @param value 原始配置值
 * @returns 归一后的合法覆盖 map（null 条目已剔除）
 */
export function validateAgentCacheRetentionOverrides(
  value: unknown,
): Record<string, CacheRetentionSettingValue> {
  const overrides: Record<string, CacheRetentionSettingValue> = {};
  if (value === undefined || value === null) {
    return overrides;
  }
  if (typeof value !== 'object' || Array.isArray(value)) {
    const received = Array.isArray(value) ? 'an array' : `a ${typeof value}`;
    throw new Error(
      `Invalid task.agentCacheRetentionOverrides: expected a map of agent name to cache retention, got ${received}.`,
    );
  }
  for (const [agentName, setting] of Object.entries(value)) {
    // info null 清除低优先项：不产出键，继承 provider 级设置
    if (setting === null) {
      continue;
    }
    if (!isCacheRetentionSettingValue(setting)) {
      throw new Error(
        `Invalid cache retention for task.agentCacheRetentionOverrides.${agentName}: ${String(
          setting,
        )}. Expected one of: ${CACHE_RETENTION_SETTING_VALUES.join(', ')}.`,
      );
    }
    overrides[agentName] = setting;
  }
  return overrides;
}

/**
 * 配置值 → 运行时保留模式：auto/未配置/非法值返回 undefined，其余原样。
 *
 * @param value 配置值
 * @returns 运行时模式
 */
export function toCacheRetentionMode(value: unknown): CacheRetentionMode | undefined {
  if (value === 'none' || value === 'short' || value === 'long') {
    return value;
  }
  return undefined;
}

/**
 * 解析指定 agent 的生效配置值：精确名覆盖优先，其次 provider 级设置。
 *
 * @param input provider 级设置 / 覆盖 map / agent 名
 * @returns 生效配置值
 */
export function resolveCacheRetentionSetting(input: {
  /** provider 级设置值 */
  providerSetting?: unknown;
  /** 已校验的 per-agent 覆盖 map */
  overrides?: Record<string, CacheRetentionSettingValue>;
  /** 当前 agent 精确名 */
  agentName?: string;
}): CacheRetentionSettingValue | undefined {
  const agentName = input.agentName?.trim();
  if (agentName && input.overrides && Object.hasOwn(input.overrides, agentName)) {
    return input.overrides[agentName];
  }
  return isCacheRetentionSettingValue(input.providerSetting)
    ? input.providerSetting
    : undefined;
}

/**
 * 解析指定 agent 的运行时保留模式（auto 映射为 undefined）。
 *
 * @param input provider 级设置 / 覆盖 map / agent 名
 * @returns 运行时保留模式
 */
export function resolveAgentCacheRetentionMode(input: {
  /** provider 级设置值 */
  providerSetting?: unknown;
  /** 已校验的 per-agent 覆盖 map */
  overrides?: Record<string, CacheRetentionSettingValue>;
  /** 当前 agent 精确名 */
  agentName?: string;
}): CacheRetentionMode | undefined {
  return toCacheRetentionMode(resolveCacheRetentionSetting(input));
}

/** prompt cache 决策 */
export interface PromptCacheRetentionDecision {
  /** 是否挂载缓存断点（none 为 false） */
  enabled: boolean;
  /** 明确 TTL 档位（auto/未配置时缺席，由调用方回退缺省） */
  ttlMode?: 'short' | 'long';
}

/**
 * 由生效配置值推导 prompt cache 决策。
 *
 * @param setting 生效配置值
 * @returns 决策结果
 */
export function resolvePromptCacheRetention(
  setting: CacheRetentionSettingValue | undefined,
): PromptCacheRetentionDecision {
  if (setting === 'none') {
    return { enabled: false };
  }
  if (setting === 'short') {
    return { enabled: true, ttlMode: 'short' };
  }
  if (setting === 'long') {
    return { enabled: true, ttlMode: 'long' };
  }
  return { enabled: true };
}
