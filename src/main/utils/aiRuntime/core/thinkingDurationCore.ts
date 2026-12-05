/**
 * thinkingDurationCore — 思考块级时长元数据纯核心。
 *
 * 口径：
 * - 时长以每个思考块的 start→end 计（毫秒），由流解析器逐块计算后写入元数据；
 * - 元数据统一挂到 yuna 命名空间，供块投影、持久化与渲染读取；
 * - 读取支持直接字段、providerOptions、providerMetadata 三来源；
 * - 只接受非负有限数字，非法值视为缺失（不伪造 0）。
 */

import type { SharedV3ProviderMetadata } from '@ai-sdk/provider';

/** 时长元数据命名空间键 */
export const THINKING_DURATION_PROVIDER_KEY = 'yuna';

/** 判断值是否为普通对象 */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** 归一化时长：仅接受非负有限数字 */
function normalizeDuration(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0
    ? value
    : undefined;
}

/**
 * 构造思考时长元数据。
 *
 * @param durationMs 思考持续毫秒数（调用方保证非负）
 * @returns 统一命名空间元数据
 */
export function buildThinkingDurationMetadata(
  durationMs: number,
): SharedV3ProviderMetadata {
  return {
    [THINKING_DURATION_PROVIDER_KEY]: { durationMs },
  };
}

/** 从命名空间对象读取合法时长 */
function readNamespaceDuration(value: unknown): number | undefined {
  if (!isRecord(value)) {
    return undefined;
  }
  const namespaced = value[THINKING_DURATION_PROVIDER_KEY];
  if (!isRecord(namespaced)) {
    return undefined;
  }
  return normalizeDuration(namespaced.durationMs);
}

/**
 * 从思考分片/块读取时长（直接字段优先，其次 providerOptions/providerMetadata）。
 *
 * @param value 分片或块对象
 * @returns 合法时长毫秒数；缺失或非法返回 undefined
 */
export function readThinkingDurationMs(value: unknown): number | undefined {
  if (!isRecord(value)) {
    return undefined;
  }
  const direct = normalizeDuration(value.durationMs);
  if (direct !== undefined) {
    return direct;
  }
  const fromOptions = readNamespaceDuration(value.providerOptions);
  if (fromOptions !== undefined) {
    return fromOptions;
  }
  return readNamespaceDuration(value.providerMetadata);
}
