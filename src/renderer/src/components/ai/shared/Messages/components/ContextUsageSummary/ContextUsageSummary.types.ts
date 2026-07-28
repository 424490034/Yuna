// info ContextUsageSummary 类型定义

import type { YuanUIMessage } from '../../../types/message';

// info 上下文用量汇总结果
export interface ContextUsageSummaryData {
  /** 消息总数 */
  messageCount: number;
  /** 总输入 token */
  totalInputTokens: number;
  /** 总输出 token */
  totalOutputTokens: number;
  /** 总 token 数 */
  totalTokens: number;
  /** 缓存命中的 token 数 */
  totalCacheTokens?: number;
  /** 总估算成本 */
  totalEstimatedCost?: number;
  /** 上下文窗口使用百分比（基于默认窗口大小） */
  contextWindowPercent: number;
}

// info ContextUsageSummary 组件 Props
export interface ContextUsageSummaryProps {
  /** 消息列表 */
  messages: YuanUIMessage[];
  /** 上下文窗口大小（默认 128000） */
  contextWindowSize?: number;
  /** 是否紧凑模式 */
  compact?: boolean;
}