// info 终端启动服务类型：请求、选项、状态快照、失败码与 typed 结果

import type { SubprocessSecurityOptions } from '../../../subprocess/subprocessSecurityTypes'
import type { LaunchExitResult, LaunchProcessState } from './launchBrokerCore'
import type { TerminalProviderSpec, TerminalProviderUnavailableReason } from './terminalLaunchTypes'

/** 服务缺省启动超时（15 秒） */
export const DEFAULT_TERMINAL_LAUNCH_TIMEOUT_MS = 15_000

/** 启动请求输入（字段在运行时校验） */
export interface TerminalLaunchRequestInput {
  /** 提供方 id（缺省走自动选择） */
  providerId?: unknown
  /** 工作目录 */
  cwd?: unknown
  /** 附加环境变量 */
  env?: unknown
  /** 超时毫秒 */
  timeoutMs?: unknown
  /** 启动标识（缺省自动生成） */
  launchId?: unknown
}

/** 终端启动服务选项 */
export interface TerminalLaunchServiceOptions {
  /** 缺省工作目录 */
  cwd?: string
  /** 缺省提供方 id */
  providerId?: string
  /** 提供方探测环境变量 */
  env?: NodeJS.ProcessEnv
  /** 目标平台（缺省取当前进程平台） */
  platform?: NodeJS.Platform
  /** 自定义提供方规格 */
  specs?: readonly TerminalProviderSpec[]
  /** 追加的可执行搜索目录 */
  searchDirs?: readonly string[]
  /** 按提供方 id 指定绝对可执行路径 */
  executableOverrides?: Readonly<Partial<Record<string, string>>>
  /** 缺省超时毫秒 */
  defaultTimeoutMs?: number
  /** 是否继承父进程环境变量 */
  inheritEnv?: boolean
  /** 输出保留字符上限 */
  maxOutputChars?: number
  /** 停止优雅等待毫秒 */
  stopGraceMs?: number
  /** 子进程安全选项 */
  security?: SubprocessSecurityOptions
}

/** 对外暴露的启动状态快照 */
export interface TerminalLaunchSnapshot {
  /** 启动标识 */
  id: string
  /** 提供方 id */
  providerId: string
  /** 子进程 pid */
  pid: number | undefined
  /** 进程状态 */
  status: LaunchProcessState
  /** 是否仍在运行 */
  running: boolean
  /** 工作目录 */
  cwd: string
  /** 可执行命令 */
  command: string
  /** 参数列表 */
  args: string[]
  /** 标准输出尾部 */
  stdout: string
  /** 标准错误尾部 */
  stderr: string
  /** 启动时间戳 */
  startedAt: number
  /** 运行时长毫秒 */
  durationMs: number
  /** 退出结果（结算后存在） */
  result?: LaunchExitResult
}

/** 终端启动服务失败码 */
export type TerminalLaunchServiceErrorCode =
  | 'invalid-request'
  | 'unknown-provider'
  | 'provider-unavailable'
  | 'invalid-cwd'
  | 'security-rejected'
  | 'spawn-failed'
  | 'duplicate-launch'
  | 'unknown-launch'
  | 'closed'

/** 终端启动服务失败结果 */
export interface TerminalLaunchFailure {
  /** 固定失败标志 */
  ok: false
  /** 失败码 */
  code: TerminalLaunchServiceErrorCode
  /** 可读说明 */
  message: string
  /** 提供方不可用原因 */
  reason?: TerminalProviderUnavailableReason
  /** 关联启动标识 */
  launchId?: string
}

/** 启动结果 */
export type TerminalLaunchStartResult =
  | { ok: true; launch: TerminalLaunchSnapshot }
  | TerminalLaunchFailure

/** 停止结果 */
export type TerminalLaunchStopResult =
  | { ok: true; launch: TerminalLaunchSnapshot }
  | TerminalLaunchFailure
