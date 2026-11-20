// info PTY 会话核心类型：后端接口、启动选项、运行快照与类型化错误

import type { SubprocessSecurityOptions } from '../../../subprocess/subprocessSecurityTypes'

/** 缺省列数 */
export const DEFAULT_TERMINAL_PTY_COLS = 120

/** 缺省行数 */
export const DEFAULT_TERMINAL_PTY_ROWS = 30

/** 输出缓冲缺省字符上限（256 KiB） */
export const DEFAULT_TERMINAL_PTY_OUTPUT_CHARS = 256 * 1024

/** 停止等待缺省毫秒 */
export const DEFAULT_TERMINAL_PTY_STOP_TIMEOUT_MS = 1_500

/** 最小列数 */
export const MIN_TERMINAL_PTY_COLS = 2

/** 最小行数 */
export const MIN_TERMINAL_PTY_ROWS = 1

/** 最大尺寸 */
export const MAX_TERMINAL_PTY_DIMENSION = 1_000

/** 会话状态 */
export type TerminalPtyStatus = 'idle' | 'running' | 'exited'

/** 会话启动命令 */
export interface TerminalPtyCommand {
  /** 提供方 id */
  providerId: string
  /** 可执行文件绝对路径 */
  executable: string
  /** 启动参数 */
  args: readonly string[]
  /** 工作目录 */
  cwd: string
}

/** 后端启动参数 */
export interface TerminalPtySpawnOptions {
  /** 可执行文件绝对路径 */
  executable: string
  /** 启动参数 */
  args: readonly string[]
  /** 工作目录 */
  cwd: string
  /** 子进程环境变量 */
  env: Record<string, string | undefined>
  /** 列数 */
  cols: number
  /** 行数 */
  rows: number
}

/** 退出事件 */
export interface TerminalPtyExitInfo {
  /** 退出码 */
  exitCode: number
  /** 终止信号 */
  signal?: number
}

/** 可释放句柄 */
export interface TerminalPtyDisposable {
  /** 释放监听 */
  dispose(): void
}

/** 后端进程句柄 */
export interface TerminalPtyProcess {
  /** 进程号 */
  readonly pid: number
  /** 注册输出监听 */
  onData(listener: (data: string) => void): TerminalPtyDisposable
  /** 注册退出监听 */
  onExit(listener: (info: TerminalPtyExitInfo) => void): TerminalPtyDisposable
  /** 写入终端输入 */
  write(data: string): void
  /** 调整终端尺寸 */
  resize(cols: number, rows: number): void
  /** 终止进程 */
  kill(): void
}

/** PTY 后端接口 */
export interface TerminalPtyBackend {
  /** 启动终端进程 */
  spawn(options: TerminalPtySpawnOptions): TerminalPtyProcess
}

/** 会话创建选项 */
export interface TerminalPtySessionOptions {
  /** 会话 id（缺省自动生成） */
  sessionId?: string
  /** 启动命令 */
  command: TerminalPtyCommand
  /** 显式环境变量覆盖 */
  env?: Record<string, unknown>
  /** 初始列数 */
  cols?: number
  /** 初始行数 */
  rows?: number
  /** 输出缓冲字符上限 */
  maxOutputChars?: number
  /** 是否继承父进程环境变量 */
  inheritEnv?: boolean
  /** 子进程安全选项 */
  security?: SubprocessSecurityOptions
  /** 自定义后端 */
  backend?: TerminalPtyBackend
  /** 可控时钟 */
  now?: () => number
  /** 停止等待毫秒 */
  stopTimeoutMs?: number
}

/** 会话运行快照 */
export interface TerminalPtySnapshot {
  /** 会话 id */
  sessionId: string
  /** 提供方 id */
  providerId: string
  /** 进程号（未启动时为 0） */
  pid: number
  /** 可执行文件 */
  shell: string
  /** 启动参数 */
  args: string[]
  /** 工作目录 */
  cwd: string
  /** 列数 */
  cols: number
  /** 行数 */
  rows: number
  /** 会话状态 */
  status: TerminalPtyStatus
  /** 有界输出 */
  output: string
  /** 启动时间毫秒 */
  startedAt: number
  /** 结束时间毫秒 */
  endedAt?: number
  /** 最近活动时间毫秒 */
  lastActivityAt: number
  /** 退出码 */
  exitCode?: number
  /** 终止信号 */
  signal?: number
}

/** 类型化错误码 */
export type TerminalPtyErrorCode =
  | 'invalid-session-id'
  | 'invalid-command'
  | 'invalid-args'
  | 'invalid-cwd'
  | 'invalid-env'
  | 'invalid-size'
  | 'already-started'
  | 'spawn-failed'

/** PTY 会话错误 */
export class TerminalPtyError extends Error {
  /** 错误码 */
  readonly code: TerminalPtyErrorCode

  constructor(code: TerminalPtyErrorCode, message: string) {
    super(message)
    this.name = 'TerminalPtyError'
    this.code = code
  }
}
/** 快照构建输入 */
export interface PtySnapshotInput {
  /** 启动命令 */
  command: TerminalPtyCommand
  /** 会话 id */
  sessionId: string
  /** 进程号 */
  pid: number
  /** 列数 */
  cols: number
  /** 行数 */
  rows: number
  /** 状态 */
  status: TerminalPtyStatus
  /** 有界输出 */
  output: string
  /** 启动时间 */
  startedAt: number
  /** 结束时间 */
  endedAt?: number
  /** 最近活动时间 */
  lastActivityAt: number
  /** 退出事件 */
  exitInfo?: TerminalPtyExitInfo
}
