/**
 * 子智能体类型定义
 * 包含子智能体运行时信息、状态、事件等
 */

/* 子智能体运行状态 */
export type SubagentStatus = 'running' | 'completed' | 'failed' | 'timeout' | 'cancelled';

/* Token 使用统计 */
export interface TokenUsage {
  input: number;
  output: number;
  cache: number;
  total: number;
}

/* 子智能体运行时信息 */
export interface SubagentRuntimeInfo {
  runId: string;
  label?: string;
  task: string;
  status: SubagentStatus;
  parentAgentId: string;
  parentSessionKey?: string;
  childAgentId: string;
  childSessionKey: string;
  createdAt: number;
  startedAt?: number;
  completedAt?: number;
  model?: string;
  thinking?: string;
  tokenUsage?: TokenUsage;
  error?: string;
  result?: string;
}

/* 子智能体事件类型 */
export type SubagentEventType =
  | 'spawned'
  | 'started'
  | 'progress'
  | 'completed'
  | 'failed'
  | 'timeout'
  | 'cancelled';

/* 子智能体事件 */
export interface SubagentEvent {
  type: SubagentEventType;
  runId: string;
  timestamp: number;
  data?: Record<string, unknown>;
}

/* 子智能体列表响应 */
export interface SubagentListResponse {
  success: boolean;
  error?: string;
  subagents: SubagentRuntimeInfo[];
  totalCount: number;
}

/* 子智能体操作响应 */
export interface SubagentActionResponse {
  success: boolean;
  error?: string;
}

/* 终止子智能体参数 */
export interface TerminateSubagentParams {
  runId: string;
  reason?: string;
}

/* 子智能体统计信息 */
export interface SubagentStats {
  totalActive: number;
  todaySpawned: number;
  todayCompleted: number;
  todayFailed: number;
  averageDuration: number;
  totalTokenUsage: TokenUsage;
}

/* 子智能体关系节点 */
export interface SubagentNode {
  id: string;
  name: string;
  type: 'parent' | 'child';
  status: SubagentStatus;
  task?: string;
  children?: SubagentNode[];
}

/* 子智能体关系图数据 */
export interface SubagentGraphData {
  nodes: Array<{
    id: string;
    label: string;
    type: 'agent' | 'subagent';
    status: SubagentStatus;
  }>;
  edges: Array<{
    source: string;
    target: string;
    label?: string;
  }>;
}
