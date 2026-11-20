// info 终端会话 PTY 桥接类型：输入、快照、结果、错误码与服务接口

import type {
  TerminalPtyServiceDataEvent,
  TerminalPtyServiceErrorCode,
  TerminalPtyServiceExitEvent,
  TerminalPtySessionSnapshot,
  TerminalPtyStartResult,
  TerminalPtyStopResult,
} from '../aiRuntime/ide/launch/terminalPtyServiceCore'
import type {
  TerminalSessionExitEvent,
  TerminalSessionInputParams,
  TerminalSessionOutputEvent,
  TerminalSessionResizeParams,
  TerminalSessionSnapshot,
  TerminalSessionStatus,
} from './types'

/** 桥接错误码（由 PTY 服务错误码翻译而来） */
export type TerminalSessionPtyErrorCode =
  | 'invalid-request'
  | 'unknown-provider'
  | 'provider-unavailable'
  | 'invalid-cwd'
  | 'security-rejected'
  | 'duplicate-session'
  | 'session-limit'
  | 'session-not-found'
  | 'stop-timeout'
  | 'spawn-failed'
  | 'bridge-closed'
  | 'unexpected-error'

/** 桥接失败结果 */
export interface TerminalSessionPtyFailure {
  /** 固定失败标志 */
  ok: false
  /** 翻译后的错误码 */
  code: TerminalSessionPtyErrorCode
  /** 可读说明 */
  message: string
  /** 相关会话 id */
  sessionId?: string
}

/** 桥接创建输入 */
export interface TerminalSessionPtyCreateInput {
  /** 会话 id */
  sessionId?: string
  /** 终端提供方 id */
  providerId?: string
  /** 工作目录 */
  cwd?: string
  /** 环境变量 */
  env?: Record<string, unknown>
  /** 列数 */
  cols?: number
  /** 行数 */
  rows?: number
  /** 归属标识 */
  ownerId?: string | null
}

/** 桥接会话快照 */
export interface TerminalSessionPtySnapshot extends TerminalSessionSnapshot {
  /** 归属标识 */
  ownerId: string | null
  /** 终端提供方 id */
  providerId: string
  /** 列数 */
  cols: number
  /** 行数 */
  rows: number
}

/** 创建结果 */
export type TerminalSessionPtyCreateResult =
  | { ok: true; session: TerminalSessionPtySnapshot }
  | TerminalSessionPtyFailure

/** 销毁结果 */
export type TerminalSessionPtyDestroyResult =
  | { ok: true; session: TerminalSessionPtySnapshot }
  | TerminalSessionPtyFailure

/** 输出读取结果 */
export interface TerminalSessionPtyOutput {
  /** 会话 id */
  sessionId: string
  /** 输出片段 */
  output: string
  /** 是否发生截断 */
  truncated: boolean
}

/** 桥接依赖的 PTY 服务能力 */
export interface TerminalSessionPtyServiceLike {
  /** 启动会话 */
  start(input: unknown): TerminalPtyStartResult
  /** 查询会话 */
  status(sessionId: string): TerminalPtySessionSnapshot | null
  /** 列出活跃会话 */
  list(): TerminalPtySessionSnapshot[]
  /** 写入数据 */
  write(sessionId: string, data: string): boolean
  /** 调整尺寸 */
  resize(sessionId: string, cols: number, rows: number): boolean
  /** 停止会话 */
  stop(sessionId: string): Promise<TerminalPtyStopResult>
  /** 订阅输出 */
  onData(listener: (event: TerminalPtyServiceDataEvent) => void): () => void
  /** 订阅退出 */
  onExit(listener: (event: TerminalPtyServiceExitEvent) => void): () => void
  /** 释放全部资源 */
  cleanup(): Promise<void>
}

/** 终端会话 PTY 桥接 */
export interface TerminalSessionPtyBridge {
  /** 创建会话 */
  create(input: TerminalSessionPtyCreateInput): TerminalSessionPtyCreateResult
  /** 写入数据 */
  write(params: TerminalSessionInputParams): boolean
  /** 调整尺寸 */
  resize(params: TerminalSessionResizeParams): boolean
  /** 销毁会话 */
  destroy(sessionId: string): Promise<TerminalSessionPtyDestroyResult>
  /** 查询会话 */
  status(sessionId: string): TerminalSessionPtySnapshot | null
  /** 列出活跃会话 */
  list(): TerminalSessionPtySnapshot[]
  /** 读取输出 */
  output(sessionId: string, maxChars?: number): TerminalSessionPtyOutput | null
  /** 订阅输出 */
  onOutput(listener: (event: TerminalSessionOutputEvent) => void): () => void
  /** 订阅退出 */
  onExit(listener: (event: TerminalSessionExitEvent) => void): () => void
  /** 释放全部资源 */
  cleanup(): Promise<void>
}

/** PTY 服务错误码到桥接错误码的映射 */
export const TERMINAL_SESSION_PTY_ERROR_CODE_MAP: Record<
  TerminalPtyServiceErrorCode,
  TerminalSessionPtyErrorCode
> = {
  'invalid-request': 'invalid-request',
  'unknown-provider': 'unknown-provider',
  'provider-unavailable': 'provider-unavailable',
  'invalid-cwd': 'invalid-cwd',
  'security-rejected': 'security-rejected',
  'duplicate-session': 'duplicate-session',
  'max-sessions': 'session-limit',
  'unknown-session': 'session-not-found',
  'stop-timeout': 'stop-timeout',
  'spawn-failed': 'spawn-failed',
  closed: 'bridge-closed',
}

/** PTY 会话状态到终端会话状态的映射 */
export function mapTerminalSessionPtyStatus(
  status: TerminalPtySessionSnapshot['status'],
): TerminalSessionStatus {
  return status === 'exited' ? 'exited' : 'running'
}

/** 桥接异常 */
export class TerminalSessionPtyError extends Error {
  /** 桥接错误码 */
  readonly code: TerminalSessionPtyErrorCode

  constructor(code: TerminalSessionPtyErrorCode, message: string) {
    super(message)
    this.name = 'TerminalSessionPtyError'
    this.code = code
  }
}
