// info JSONL 子进程客户端公共类型与错误定义

import type {
  SubprocessSecurityErrorCode,
  SubprocessSecurityOptions,
} from './subprocessSecurityTypes'

/** 默认请求超时（30 秒） */
export const DEFAULT_WORKER_REQUEST_TIMEOUT_MS = 30_000

/** 默认 stderr 尾部保留字节 */
export const DEFAULT_STDERR_TAIL_BYTES = 16 * 1024

/** 子进程客户端错误码 */
export type WorkerClientErrorCode =
  | 'spawn'
  | 'timeout'
  | 'cancelled'
  | 'exited'
  | 'stopped'
  | 'remote'
  | 'protocol'
  | 'security'
  | 'auth'

/** 子进程客户端错误 */
export class WorkerClientError extends Error {
  /** 错误码 */
  readonly code: WorkerClientErrorCode
  /** stderr 尾部快照 */
  readonly stderrTail: string
  /** worker 返回的远程错误码 */
  readonly remoteCode?: string
  /** 安全校验失败码 */
  readonly securityCode?: SubprocessSecurityErrorCode

  constructor(
    code: WorkerClientErrorCode,
    message: string,
    details: {
      stderrTail?: string
      remoteCode?: string
      securityCode?: SubprocessSecurityErrorCode
    } = {},
  ) {
    super(message)
    this.name = 'WorkerClientError'
    this.code = code
    this.stderrTail = details.stderrTail ?? ''
    this.remoteCode = details.remoteCode
    this.securityCode = details.securityCode
  }
}

/** 构造客户端选项 */
export interface JsonlWorkerOptions {
  /** 启动命令 */
  command: string
  /** 启动参数 */
  args?: readonly string[]
  /** 工作目录 */
  cwd?: string
  /** 子进程环境 */
  env?: Record<string, string | undefined>
  /** stderr 尾部保留字节 */
  stderrTailBytes?: number
  /** 缺省请求超时毫秒 */
  requestTimeoutMs?: number
  /** 安全校验选项（缺省不启用） */
  security?: SubprocessSecurityOptions
}

/** 单次请求选项 */
export interface WorkerRequestOptions {
  /** 本次请求超时毫秒 */
  timeoutMs?: number
  /** 取消信号 */
  signal?: AbortSignal
}

/** 等待中的请求 */
export interface PendingRequest {
  /** 成功回调 */
  resolve: (value: unknown) => void
  /** 失败回调 */
  reject: (error: unknown) => void
  /** 超时定时器 */
  timer: NodeJS.Timeout
  /** 外部取消信号 */
  signal?: AbortSignal
  /** 取消监听器 */
  onAbort: () => void
}

/** 写入子进程的控制消息 */
export interface ControlMessage {
  /** 消息类型 */
  type: 'cancel' | 'shutdown' | 'auth' | 'auth-ok' | 'auth-failed'
  /** 目标请求 id */
  id?: string
  /** 认证令牌 */
  token?: string
}

/** 请求消息 */
export interface RequestMessage {
  /** 请求 id */
  id: string
  /** 方法名 */
  method: string
  /** 参数 */
  params?: unknown
}
