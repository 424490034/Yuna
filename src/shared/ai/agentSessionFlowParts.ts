// info Agent Session Flow Parts 类型
// info 后台智能体在其产生轮次结束后发出的实时父级 parts
// info 按键控为拥有根智能体工具调用的持久化助手消息

// info 消息 Part 联合类型（内联定义，避免跨进程依赖）
// info 与 renderer 端的 YuanMessagePart 保持结构一致
type YuanMessagePart =
  | { type: 'text'; id: string; timestamp: number; text: string }
  | { type: 'reasoning'; id: string; timestamp: number; text: string; collapsed?: boolean; duration?: number }
  | { type: 'tool-call'; id: string; timestamp: number; toolCallId: string; toolName: string; args: Record<string, unknown>; approvalState?: string; approvalId?: string; approval?: { approved: boolean; reason?: string } }
  | { type: 'tool-result'; id: string; timestamp: number; toolCallId: string; toolName: string; result: string; isError?: boolean }
  | { type: 'error'; id: string; timestamp: number; message: string; code?: string; retryable?: boolean }
  | { type: 'file'; id: string; timestamp: number; url: string; mediaType: string; filename?: string; path?: string }
  | { type: 'citation'; id: string; timestamp: number; title: string; url?: string; content?: string }
  | { type: 'subagent'; id: string; timestamp: number; agentId: string; agentName: string; task: string; status: 'running' | 'completed' | 'failed'; parts: Record<string, unknown>[]; error?: string }
  | { type: 'data-agent-task-event'; id: string; timestamp: number; data: { agentId: string; agentName: string; task: string; status: 'running' | 'completed' | 'error'; parts: Record<string, unknown>[]; error?: string; output?: string; tokenUsage?: { input: number; output: number } } }
  | { type: 'data-translation'; id: string; timestamp: number; sourceText: string; translatedText: string; targetLanguage: string; sourceLanguage?: string }
  | { type: 'knowledge-ref'; id: string; timestamp: number; references: Array<{ source: string; title: string; chunkContent: string; score: number; baseId: string; itemId: string }> };

// info 实时父级 parts（按键控为持久化助手消息）
export type AgentSessionFlowParts = Record<string, YuanMessagePart[]>;

// info 共享缓存 key 生成函数
export const AGENT_SESSION_FLOW_PARTS_CACHE_KEY = (
  sessionId: string,
) => `agent.session.flow_parts.${sessionId}` as const;