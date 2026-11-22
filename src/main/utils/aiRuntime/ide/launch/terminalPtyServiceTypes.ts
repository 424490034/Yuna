// info PTY 宿主服务类型：启动输入、服务选项、快照、事件与类型化失败

import type { SubprocessSecurityOptions } from '../../../subprocess/subprocessSecurityTypes'
import type { TerminalPtyBackend, TerminalPtyExitInfo, TerminalPtySnapshot } from './terminalPtyTypes'
import type { TerminalProviderSpec, TerminalProviderUnavailableReason } from './terminalLaunchTypes'

/** 缺省最大并发会话数 */
export const DEFAULT_TERMINAL_PTY_MAX_SESSIONS = 8

/** 缺省历史保留条数 */
export const DEFAULT_TERMINAL_PTY_HISTORY_LIMIT = 50

/** 缺省空闲扫描间隔毫秒 */
export const DEFAULT_TERMINAL_PTY_IDLE_SWEEP_MS = 1_000

/** 服务启动输入 */
export interface TerminalPtyStartInput {
  /** 会话 id */
  sessionId?: unknown
  /** 提供方 id */
  providerId?: unknown
  /** 工作目录 */
  cwd?: unknown
  /** 环境变量 */
  env?: unknown
  /** 列数 */
  cols?: unknown
  /** 行数 */
  rows?: unknown
  /** 归属标识 */
  ownerId?: unknown
}

/** 服务选项 */
export interface TerminalPtyServiceOptions {
  /** 缺省工作目录 */
  cwd?: string
  /** 缺省提供方 id */
  providerId?: string
  /** 提供方探测环境 */
  env?: NodeJS.ProcessEnv
  /** 目标平台 */
  platform?: NodeJS.Platform
  /** 自定义提供方规格 */
  specs?: readonly TerminalProviderSpec[]
  /** 追加搜索目录 */
  searchDirs?: readonly string[]
  /** 可执行文件覆盖 */
  executableOverrides?: Readonly<Partial<Record<string, string>>>
  /** 是否继承父进程环境变量 */
  inheritEnv?: boolean
  /** 输出缓冲字符上限 */
  maxOutputChars?: number
  /** 最大并发会话数 */
  maxSessions?: number
  /** 历史保留条数 */
  historyLimit?: number
  /** 空闲超时毫秒（0 表示关闭） */
  idleTimeoutMs?: number
  /** 空闲扫描间隔毫秒 */
  idleSweepIntervalMs?: number
  /** 停止等待毫秒 */
  stopTimeoutMs?: number
  /** 自定义 PTY 后端 */
  backend?: TerminalPtyBackend
  /** 子进程安全选项 */
  security?: SubprocessSecurityOptions
  /** 可控时钟 */
  now?: () => number
  /** 缺省归属标识 */
  ownerId?: string | null
}

/** 服务会话快照 */
export interface TerminalPtySessionSnapshot extends TerminalPtySnapshot {
  /** 归属标识 */
  ownerId: string | null
}

/** 服务输出事件 */
export interface TerminalPtyServiceDataEvent {
  /** 会话 id */
  sessionId: string
  /** 输出数据 */
  data: string
}

/** 服务退出事件 */
export interface TerminalPtyServiceExitEvent extends TerminalPtyExitInfo {
  /** 会话 id */
  sessionId: string
}

/** 服务错误码 */
export type TerminalPtyServiceErrorCode =
  | 'invalid-request'
  | 'unknown-provider'
  | 'provider-unavailable'
  | 'invalid-cwd'
  | 'security-rejected'
  | 'duplicate-session'
  | 'max-sessions'
  | 'unknown-session'
  | 'stop-timeout'
  | 'spawn-failed'
  | 'closed'

/** 服务失败结果 */
export interface TerminalPtyServiceFailure {
  /** 固定失败标志 */
  ok: false
  /** 错误码 */
  code: TerminalPtyServiceErrorCode
  /** 可读说明 */
  message: string
  /** 提供方不可用原因 */
  reason?: TerminalProviderUnavailableReason
  /** 相关会话 id */
  sessionId?: string
}

/** 启动结果 */
export type TerminalPtyStartResult =
  | { ok: true; session: TerminalPtySessionSnapshot }
  | TerminalPtyServiceFailure

/** 停止结果 */
export type TerminalPtyStopResult =
  | { ok: true; session: TerminalPtySessionSnapshot }
  | TerminalPtyServiceFailure
