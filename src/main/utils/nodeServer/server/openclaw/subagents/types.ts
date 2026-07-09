/**
 * 子智能体共享类型定义
 * 集中管理所有子智能体相关的类型和工具函数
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

/* 子智能体统计信息 */
export interface SubagentStats {
  totalActive: number;
  todaySpawned: number;
  todayCompleted: number;
  todayFailed: number;
  averageDuration: number;
  totalTokenUsage: TokenUsage;
}

/* 图节点 */
export interface GraphNode {
  id: string;
  label: string;
  type: 'agent' | 'subagent';
  status: string;
}

/* 图边 */
export interface GraphEdge {
  id: string;
  source: string;
  target: string;
  label?: string;
}

/* 图数据 */
export interface GraphData {
  nodes: GraphNode[];
  edges: GraphEdge[];
}

/* Gateway 响应基础类型 */
export type GatewayResponse<T = unknown> = {
  success?: boolean;
  error?: string;
} & {
  [K in keyof T]?: T[K];
};

/* 默认统计 */
export const defaultStats: SubagentStats = {
  totalActive: 0,
  todaySpawned: 0,
  todayCompleted: 0,
  todayFailed: 0,
  averageDuration: 0,
  totalTokenUsage: { input: 0, output: 0, cache: 0, total: 0 },
};

/* 默认图数据 */
export const defaultGraphData: GraphData = {
  nodes: [],
  edges: [],
};

/* 标准化错误消息 */
export function formatErrorMessage(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }

  if (typeof error === 'string') {
    return error;
  }

  if (error && typeof error === 'object' && 'message' in error) {
    return String((error as { message: unknown }).message);
  }

  return '未知错误';
}

/* 验证必填字段 */
export function validateRequiredFields(
  fields: Record<string, unknown>,
  fieldNames: string[],
): { valid: boolean; error?: string } {
  for (const fieldName of fieldNames) {
    const value = fields[fieldName];
    if (value === undefined || value === null || value === '') {
      return { valid: false, error: `${fieldName} 参数缺失` };
    }
  }

  return { valid: true };
}

/* 判断 Gateway 是否可用 */
export function isGatewayAvailable(client: unknown): client is NonNullable<typeof client> {
  return client !== null && client !== undefined;
}
