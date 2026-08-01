// info AI 域 IPC 错误码
// info 与 cherry-studio 的 src/shared/ipc/errors/ai.ts 对齐
// info 定义 AI 请求失败、Agent 任务未找到等错误码

import { IpcError } from './IpcError';

// info AI 域 IPC 错误码
export const aiErrorCodes = {
  // info AI 请求失败
  AI_REQUEST_FAILED: 'AI_REQUEST_FAILED',
  // info Agent 任务未找到
  AI_AGENT_TASK_NOT_FOUND: 'AI_AGENT_TASK_NOT_FOUND',
  // info Agent 任务触发器无效
  AI_AGENT_TASK_TRIGGER_INVALID: 'AI_AGENT_TASK_TRIGGER_INVALID',
} as const;

// info 序列化错误类型
export interface SerializedError {
  message: string;
  statusCode?: number;
  responseBody?: string;
  subtype?: string;
}

// info 从 IpcError 中提取 AI 请求失败的详细错误信息
export function aiErrorDetail(e: unknown): SerializedError | undefined {
  return e instanceof IpcError && e.code === aiErrorCodes.AI_REQUEST_FAILED ? (e.data as SerializedError) : undefined;
}