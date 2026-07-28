// info ContextUsageSummary 计算工具 — 汇总消息列表中的 token 用量

import type { ContextUsageSummaryData } from './ContextUsageSummary.types';
import type { YuanUIMessage } from '../../../types/message';

/** 默认上下文窗口大小（128K tokens） */
const DEFAULT_CONTEXT_WINDOW = 128_000;

/**
 * 计算消息列表的上下文用量汇总
 * 遍历所有消息的 metadata.stats 和 metadata 顶层 token 字段
 */
export function calculateContextUsage(
  messages: YuanUIMessage[],
  contextWindowSize: number = DEFAULT_CONTEXT_WINDOW,
): ContextUsageSummaryData {
  let totalInputTokens = 0;
  let totalOutputTokens = 0;
  let totalCacheTokens = 0;
  let totalEstimatedCost = 0;
  let hasCacheData = false;
  let hasCostData = false;

  for (const msg of messages) {
    // info 优先使用 stats 字段
    if (msg.metadata?.stats) {
      totalInputTokens += msg.metadata.stats.inputTokens || 0;
      totalOutputTokens += msg.metadata.stats.outputTokens || 0;
      if (msg.metadata.stats.cacheTokens !== undefined) {
        totalCacheTokens += msg.metadata.stats.cacheTokens;
        hasCacheData = true;
      }
      if (msg.metadata.stats.estimatedCost !== undefined) {
        totalEstimatedCost += msg.metadata.stats.estimatedCost;
        hasCostData = true;
      }
    } else {
      // info 回退到 metadata 顶层字段
      totalInputTokens += msg.metadata?.promptTokens || 0;
      totalOutputTokens += msg.metadata?.completionTokens || 0;
    }
  }

  const totalTokens = totalInputTokens + totalOutputTokens;
  const contextWindowPercent = Math.round(
    (totalTokens / contextWindowSize) * 100,
  );

  return {
    messageCount: messages.length,
    totalInputTokens,
    totalOutputTokens,
    totalTokens,
    totalCacheTokens: hasCacheData ? totalCacheTokens : undefined,
    totalEstimatedCost: hasCostData ? totalEstimatedCost : undefined,
    contextWindowPercent,
  };
}