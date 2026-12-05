// info MCP 管理工具运行时基础设施
// info 提供错误类型、超时包裹、审计 ID、时间源与共享状态工厂

import { randomUUID } from 'node:crypto';
import type { McpAdminDeps, McpAdminErrorCode, McpAdminResult, McpAdminRuntimeState } from './types';

// info 同一 server 名称的安装冷却窗口（防重复安装风暴）
export const INSTALL_COOLDOWN_MS = 10_000;

// info 编排内部错误（携带可读错误码）
export class McpAdminOperationError extends Error {
  // info 错误码
  readonly code: McpAdminErrorCode;

  // info 构造可读错误
  constructor(code: McpAdminErrorCode, message: string) {
    super(message);
    this.code = code;
    this.name = 'McpAdminOperationError';
  }
}

// info 创建运行时状态（并发去重 + 安装节流）
export function createMcpAdminRuntimeState(): McpAdminRuntimeState {
  return {
    inflight: new Map<string, Promise<McpAdminResult>>(),
    lastAttemptAt: new Map<string, number>(),
  };
}

// info 通用超时包裹（超时抛出可读错误，并清理计时器）
export async function withTimeout<T>(
  promise: Promise<T>,
  timeoutMs: number,
  label: string,
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<T>((_resolve, reject) => {
        timer = setTimeout(() => {
          reject(new McpAdminOperationError('timeout', `${label} 超时(${timeoutMs}ms)`));
        }, timeoutMs);
      }),
    ]);
  } finally {
    if (timer) {
      clearTimeout(timer);
    }
  }
}

// info 生成审计记录 ID
export function createAuditId(): string {
  return randomUUID();
}

// info 解析当前时间函数
export function resolveNow(deps: McpAdminDeps): () => number {
  return deps.now ?? Date.now;
}
