/**
 * Responses 压缩请求项（compaction_trigger）
 *
 * 口径：
 * - 仅在**启用压缩触发**时，向 Responses 请求的 `input` 追加重启项；
 * - 常规轮次请求体**逐字节不变**（未启用时原样返回入参引用）；
 * - 触发项形状固定，避免影响既有前缀缓存。
 */

/** 压缩触发项 */
export interface CompactionTriggerItem {
  /** 类型判别 */
  type: 'compaction_trigger';
  /** 压缩目标（保留最近多少 token） */
  keep_recent_tokens?: number;
}

/** 请求体最小形状 */
export interface ResponsesRequestBodyLike {
  /** 输入项序列 */
  input?: unknown[];
  [key: string]: unknown;
}

/** 追加重压触发项的入参 */
export interface AppendCompactionTriggerInput {
  /** 原始请求体 */
  body: ResponsesRequestBodyLike;
  /** 是否启用 */
  enabled: boolean;
  /** 保留最近 token 预算 */
  keepRecentTokens?: number;
}

/**
 * 构造压缩触发项
 *
 * @param keepRecentTokens 保留最近 token 预算
 * @returns 触发项（预算缺省时不带该字段）
 */
export function buildCompactionTriggerItem(keepRecentTokens?: number): CompactionTriggerItem {
  if (typeof keepRecentTokens === 'number' && Number.isFinite(keepRecentTokens) && keepRecentTokens >= 0) {
    return { type: 'compaction_trigger', keep_recent_tokens: Math.floor(keepRecentTokens) };
  }
  return { type: 'compaction_trigger' };
}

/**
 * 向请求体追加压缩触发项
 *
 * 未启用时返回入参引用（保证常规轮次请求体逐字节不变）。
 *
 * @param input 追加入参
 * @returns 请求体（启用时为新对象）
 */
export function appendCompactionTrigger(
  input: AppendCompactionTriggerInput,
): ResponsesRequestBodyLike {
  if (!input.enabled) {
    return input.body;
  }
  const existing = Array.isArray(input.body.input) ? input.body.input : [];
  return {
    ...input.body,
    input: [...existing, buildCompactionTriggerItem(input.keepRecentTokens)],
  };
}

/**
 * 判断输入项是否为压缩触发项
 *
 * @param item 输入项
 * @returns 是否触发项
 */
export function isCompactionTriggerItem(item: unknown): item is CompactionTriggerItem {
  if (!item || typeof item !== 'object') {
    return false;
  }
  return (item as { type?: unknown }).type === 'compaction_trigger';
}
