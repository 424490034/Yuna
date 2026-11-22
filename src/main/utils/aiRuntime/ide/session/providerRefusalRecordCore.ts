/**
 * providerRefusalRecordCore — 会话拒绝标记载荷（纯核心）
 *
 * 只有真实内容拒绝才生成标记；限流、鉴权、余额与未知错误返回 null，
 * 避免普通失败被误当作拒绝而跳过历史回放。
 */

import {
  classifyProviderFailure,
  type ProviderFailureInput,
  type ProviderFailureKind,
} from './providerRefusalCore';

/** 会话拒绝标记的 custom 载荷类型 */
export const PROVIDER_REFUSAL_ENTRY_TYPE = 'provider_refusal';

/** 会话拒绝标记载荷版本 */
export const PROVIDER_REFUSAL_ENTRY_VERSION = 1;

/** 会话中的拒绝标记载荷 */
export interface ProviderRefusalRecord {
  /** 载荷类型 */
  type: typeof PROVIDER_REFUSAL_ENTRY_TYPE;
  /** 载荷版本 */
  version: typeof PROVIDER_REFUSAL_ENTRY_VERSION;
  /** 失败大类 */
  kind: ProviderFailureKind;
  /** 固定为 true（本载荷只记录真实拒绝） */
  isRefusal: true;
  /** 是否可重试 */
  retryable: boolean;
  /** 是否额度上限 */
  usageLimit: boolean;
  /** 稳定标签 */
  label: string;
  /** 可读说明 */
  message: string;
  /** 记录时间戳 */
  timestamp: number;
  /** 厂商标识 */
  provider?: string;
  /** 模型标识 */
  model?: string;
  /** 结束原因 */
  stopReason?: string;
  /** 结束明细类型 */
  stopType?: string;
  /** provider 给出的拒答分类 */
  category?: string;
}

/** 构建拒绝标记的输入 */
export interface ProviderRefusalRecordInput extends ProviderFailureInput {
  /** 厂商标识 */
  provider?: string;
  /** 模型标识 */
  model?: string;
  /** 时间戳（缺省当前时间） */
  timestamp?: number;
}

/** 合法失败大类守卫 */
function isProviderFailureKind(value: unknown): value is ProviderFailureKind {
  return (
    value === 'rate_limit' ||
    value === 'content_refusal' ||
    value === 'auth_failure' ||
    value === 'insufficient_balance' ||
    value === 'unknown'
  );
}

/** 读取可选字符串（空白视为缺省） */
function readOptionalString(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}

/**
 * 构建会话拒绝标记；非内容拒绝返回 null，普通错误不会写入标记。
 * @param input 失败上下文与模型身份
 * @returns 拒绝标记载荷或 null
 */
export function buildProviderRefusalRecord(
  input: ProviderRefusalRecordInput,
): ProviderRefusalRecord | null {
  const classification = classifyProviderFailure(input);
  if (!classification.isRefusal) {
    return null;
  }
  const provider = readOptionalString(input.provider);
  const model = readOptionalString(input.model);
  const stopReason = readOptionalString(input.stopReason);
  const stopType = readOptionalString(input.stopType);
  return {
    type: PROVIDER_REFUSAL_ENTRY_TYPE,
    version: PROVIDER_REFUSAL_ENTRY_VERSION,
    kind: classification.kind,
    isRefusal: true,
    retryable: classification.retryable,
    usageLimit: classification.usageLimit,
    label: classification.label,
    message: classification.message,
    timestamp: input.timestamp ?? Date.now(),
    ...(provider ? { provider } : {}),
    ...(model ? { model } : {}),
    ...(stopReason ? { stopReason } : {}),
    ...(stopType ? { stopType } : {}),
    ...(classification.category ? { category: classification.category } : {}),
  };
}

/**
 * 从 custom entry 载荷解析拒绝标记。
 * @param data 条目载荷
 * @returns 合法标记或 null
 */
export function readProviderRefusalRecord(data: unknown): ProviderRefusalRecord | null {
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    return null;
  }
  const record = data as Record<string, unknown>;
  if (
    record.type !== PROVIDER_REFUSAL_ENTRY_TYPE ||
    record.version !== PROVIDER_REFUSAL_ENTRY_VERSION ||
    record.isRefusal !== true ||
    !isProviderFailureKind(record.kind) ||
    typeof record.label !== 'string' ||
    typeof record.message !== 'string' ||
    typeof record.retryable !== 'boolean' ||
    typeof record.usageLimit !== 'boolean' ||
    typeof record.timestamp !== 'number'
  ) {
    return null;
  }
  const provider = readOptionalString(record.provider);
  const model = readOptionalString(record.model);
  const stopReason = readOptionalString(record.stopReason);
  const stopType = readOptionalString(record.stopType);
  const category = readOptionalString(record.category);
  return {
    type: PROVIDER_REFUSAL_ENTRY_TYPE,
    version: PROVIDER_REFUSAL_ENTRY_VERSION,
    kind: record.kind,
    isRefusal: true,
    retryable: record.retryable,
    usageLimit: record.usageLimit,
    label: record.label,
    message: record.message,
    timestamp: record.timestamp,
    ...(provider ? { provider } : {}),
    ...(model ? { model } : {}),
    ...(stopReason ? { stopReason } : {}),
    ...(stopType ? { stopType } : {}),
    ...(category ? { category } : {}),
  };
}

/**
 * 判定会话条目是否为拒绝标记（用于跳过历史回放）。
 * @param entry 会话条目最小形状
 */
export function isProviderRefusalEntry(entry: {
  kind?: unknown;
  data?: unknown;
}): boolean {
  return entry.kind === 'custom' && readProviderRefusalRecord(entry.data) !== null;
}
