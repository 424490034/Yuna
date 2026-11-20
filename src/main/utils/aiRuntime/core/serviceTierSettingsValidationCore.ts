/**
 * 服务等级设置归一与校验：按供应商族枚举，未知族与未知等级明确拒绝。
 *
 * 口径：
 * - 旧标量（priority / openai-only / claude-only 等）迁移为按族映射；
 * - 对象形态只允许 openai / anthropic / google 三族；
 * - 每族取值必须在族枚举内，none 表示省略参数；
 * - 未知值抛出错误，由设置写入层转换为可读拒绝信息。
 */

import { coerceServiceTierByFamily, isServiceTierFamily, isServiceTierForFamily } from './serviceTierCore';

/** 省略参数的哨兵值 */
const NONE_TIER = 'none';

/** 判断是否为普通对象 */
function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * 归一服务等级设置：迁移旧标量，其余保持原样交由校验拒绝。
 * @param value 原始设置值
 * @returns 归一后的值
 */
export function normalizeServiceTierSetting(value: unknown): unknown {
  if (typeof value !== 'string') {
    return value;
  }
  const trimmed = value.trim();
  if (trimmed === '' || trimmed === NONE_TIER) {
    return { openai: NONE_TIER, anthropic: NONE_TIER, google: NONE_TIER };
  }
  const migrated = coerceServiceTierByFamily(trimmed);
  if (migrated) {
    return migrated;
  }
  // 未知标量保留为 openai 值，交给校验层明确拒绝
  return { openai: trimmed };
}

/**
 * 校验服务等级设置：族与族内取值都必须在枚举内。
 * @param value 归一后的设置值
 */
export function validateServiceTierSetting(value: unknown): void {
  if (!isPlainRecord(value)) {
    throw new Error('serviceTier 必须是按供应商族的映射对象');
  }
  for (const [family, raw] of Object.entries(value)) {
    if (!isServiceTierFamily(family)) {
      throw new Error(`未知供应商族：${family}（可选 openai/anthropic/google）`);
    }
    if (typeof raw !== 'string') {
      throw new Error(`供应商族 ${family} 的服务等级必须是字符串`);
    }
    if (raw === NONE_TIER) {
      continue;
    }
    if (!isServiceTierForFamily(family, raw)) {
      throw new Error(`供应商族 ${family} 不支持服务等级：${raw}`);
    }
  }
}
