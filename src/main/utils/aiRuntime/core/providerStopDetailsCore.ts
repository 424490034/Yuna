/**
 * providerStopDetailsCore — provider 结束明细（stop details）归一化读取纯核心。
 *
 * provider 在拒答/敏感过滤等终止场景会给出结构化结束明细（type/category/explanation），
 * 其中 category 可能标为 `reasoning_extraction`。适配层把该明细随错误事件与轮末信号透出，
 * 供回合重试层做分类编排；本文件只做形态归一，不参与重试决策。
 */

/** provider 结束明细（字段均可缺省） */
export interface ProviderStopDetails {
  /** 结束明细类型（如 refusal / sensitive / pause_turn） */
  type?: string;
  /** 策略分类（如 reasoning_extraction） */
  category?: string;
  /** 可读解释（provider 原文） */
  explanation?: string;
  /** 结束原因（finish/stop reason 原文） */
  stopReason?: string;
}

/** 未知值安全收窄为普通对象 */
function asRecord(value: unknown): Record<string, unknown> | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return undefined;
  }
  return value as Record<string, unknown>;
}

/** 从对象按候选键读取非空字符串 */
function readString(
  record: Record<string, unknown> | undefined,
  keys: readonly string[],
): string | undefined {
  if (!record) {
    return undefined;
  }
  for (const key of keys) {
    const value = record[key];
    if (typeof value === 'string' && value.trim()) {
      return value.trim();
    }
  }
  return undefined;
}

/**
 * 从错误对象/消息对象读取结束明细（兼容 stopDetails / stop_details 嵌套与顶层字段）。
 *
 * 分类错误常把上游原始错误包在 cause 链中，结束明细可能只挂在底层错误上；
 * 顶层无命中时按有界深度沿 cause 链继续读取。
 *
 * @param source 错误、消息或流事件对象
 * @param depth 当前 cause 链深度（内部递归用）
 * @returns 归一化结束明细；无任何字段时返回 undefined
 */
export function readProviderStopDetails(
  source: unknown,
  depth = 0,
): ProviderStopDetails | undefined {
  const record = asRecord(source);
  if (!record) {
    return undefined;
  }
  const anthropicMeta = asRecord(asRecord(record.providerMetadata)?.anthropic);
  const nested =
    asRecord(record.stopDetails) ??
    asRecord(record.stop_details) ??
    asRecord(anthropicMeta?.stopDetails) ??
    asRecord(anthropicMeta?.stop_details) ??
    anthropicMeta;
  const type = readString(nested, ['type']) ?? readString(record, ['stopType', 'stop_type']);
  const category =
    readString(nested, ['category']) ??
    readString(record, ['category', 'refusalCategory', 'stopCategory']);
  const explanation = readString(nested, ['explanation']) ?? readString(record, ['explanation']);
  const stopReason = readString(record, ['stopReason', 'stop_reason']);
  if (type || category || explanation || stopReason) {
    return {
      ...(type ? { type } : {}),
      ...(category ? { category } : {}),
      ...(explanation ? { explanation } : {}),
      ...(stopReason ? { stopReason } : {}),
    };
  }
  // info 顶层无结束明细：沿 cause 链读取底层错误携带的明细（深度有界防环）
  if (depth < 3 && record.cause !== undefined && record.cause !== null) {
    return readProviderStopDetails(record.cause, depth + 1);
  }
  return undefined;
}

/**
 * 判断结束明细是否为推理抽取拒答（category = reasoning_extraction）。
 * @param details 归一化结束明细
 */
export function isReasoningExtractionStop(details: ProviderStopDetails | undefined): boolean {
  return (details?.category ?? '').trim() === 'reasoning_extraction';
}
