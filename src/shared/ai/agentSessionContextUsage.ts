// info Agent Session 上下文用量类型
// info 驱动层返回 SDK 的 context-usage 载荷原样（query.getContextUsage()），
// info 因此直接别名 SDK 类型而非手动镜像——SDK 的形状变更会在编译时暴露，而非静默导致缓存契约偏离

import type { SDKControlGetContextUsageResponse } from '@anthropic-ai/claude-agent-sdk';

// info 上下文用量类型（直接别名 SDK 类型）
export type AgentSessionContextUsage = SDKControlGetContextUsageResponse;

// info 共享缓存 key 生成函数
export const AGENT_SESSION_CONTEXT_USAGE_CACHE_KEY = (
  sessionId: string,
) => `agent.session.context_usage.${sessionId}` as const;