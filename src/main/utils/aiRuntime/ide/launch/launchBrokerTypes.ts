// info 启动代理公共类型、默认值与错误定义

import type { SubprocessSecurityOptions } from '../../../subprocess/subprocessSecurityTypes'
import type { LaunchProviderKind, LaunchProviderPolicy } from './launchTypes'

/** 默认标准输出/错误保留字符数 */
export const DEFAULT_MAX_LAUNCH_OUTPUT_CHARS = 64 * 1024

/** 默认停止优雅等待毫秒 */
export const DEFAULT_LAUNCH_STOP_GRACE_MS = 500

/** 进程状态 */
export type LaunchProcessState =
  | 'running'
  | 'stopping'
  | 'exited'
  | 'failed'
  | 'stopped'
  | 'timed-out'

/** 进程退出结果 */
export interface LaunchExitResult {
  /** 退出码 */
  code: number | null
  /** 终止信号 */
  signal: NodeJS.Signals | null
  /** 是否因超时终止 */
  timedOut: boolean
  /** 是否由显式停止触发 */
  stopped: boolean
  /** 运行时长毫秒 */
  durationMs: number
  /** 启动失败原因 */
  error?: string
}

/** 启动进程选项 */
export interface LaunchProcessOptions {
  /** 进程标识 */
  id: string
  /** 输出保留字符上限 */
  maxOutputChars?: number
  /** 停止优雅等待毫秒 */
  stopGraceMs?: number
  /** 是否继承父进程环境变量 */
  inheritEnv?: boolean
  /** 子进程安全选项（缺省不启用） */
  security?: SubprocessSecurityOptions
  /** 输出块回调（stdout/stderr 到达即回调；不改变有界尾部缓冲语义） */
  onOutput?: (channel: 'stdout' | 'stderr', chunk: string) => void
}

/** 启动代理选项 */
export interface LaunchBrokerOptions {
  /** 提供方白名单 */
  providers: readonly LaunchProviderPolicy[]
  /** 缺省工作目录 */
  defaultCwd: string
  /** 缺省超时毫秒 */
  defaultTimeoutMs?: number
  /** 支持的提供方类型 */
  supportedKinds?: readonly LaunchProviderKind[]
  /** 输出保留字符上限 */
  maxOutputChars?: number
  /** 停止优雅等待毫秒 */
  stopGraceMs?: number
  /** 是否继承父进程环境变量 */
  inheritEnv?: boolean
  /** 子进程安全选项（缺省不启用） */
  security?: SubprocessSecurityOptions
}

/** 启动代理错误码 */
export type LaunchBrokerErrorCode =
  | 'invalid-normalized-request'
  | 'unsupported-provider'
  | 'invalid-process-id'

/** 启动代理错误 */
export class LaunchBrokerError extends Error {
  /** 错误码 */
  readonly code: LaunchBrokerErrorCode

  constructor(code: LaunchBrokerErrorCode, message: string) {
    super(message)
    this.name = 'LaunchBrokerError'
    this.code = code
  }
}
