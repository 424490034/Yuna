// info TokenMetrics Props 类型定义
import type { MessageStats } from '../../../types/message';

/** Token 使用量信息（来自 metadata 顶层字段） */
export interface TokenUsage {
  // info 输入 token 数
  inputTokens?: number;
  // info 输出 token 数
  outputTokens?: number;
  // info 总 token 数
  totalTokens?: number;
}

/** TokenMetrics 组件 Props */
export interface TokenMetricsProps {
  // info 消息统计信息
  stats?: MessageStats;
  // info Token 使用量（来自 metadata 顶层字段）
  tokenUsage?: TokenUsage;
}
