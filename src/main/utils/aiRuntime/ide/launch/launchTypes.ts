// info 启动请求公共类型、默认值与错误定义

/** 默认启动超时（15 秒） */
export const DEFAULT_LAUNCH_TIMEOUT_MS = 15_000

/** 默认单提供方超时上限（5 分钟） */
export const DEFAULT_MAX_LAUNCH_TIMEOUT_MS = 5 * 60 * 1000

/** 默认参数数量上限 */
export const DEFAULT_MAX_LAUNCH_ARGS = 128

/** 启动提供方类型 */
export type LaunchProviderKind = 'terminal' | 'app'

/** 启动提供方白名单策略 */
export interface LaunchProviderPolicy {
  /** 提供方 id */
  id: string
  /** 提供方类型 */
  kind: LaunchProviderKind
  /** 允许启动的可执行文件 */
  executable: string
  /** 参数数量上限 */
  maxArgs?: number
  /** 超时上限毫秒 */
  maxTimeoutMs?: number
}

/** 原始启动请求（可能来自外部输入） */
export interface LaunchRequestInput {
  /** 提供方 id */
  providerId?: unknown
  /** 可执行命令 */
  command?: unknown
  /** 参数列表 */
  args?: unknown
  /** 工作目录 */
  cwd?: unknown
  /** 环境变量 */
  env?: unknown
  /** 超时毫秒 */
  timeoutMs?: unknown
}

/** 归一化后的启动请求 */
export interface NormalizedLaunchRequest {
  /** 提供方 id */
  providerId: string
  /** 提供方类型 */
  kind: LaunchProviderKind
  /** 可执行命令 */
  command: string
  /** 参数列表 */
  args: string[]
  /** 绝对工作目录 */
  cwd: string
  /** 环境变量（已剔除 undefined） */
  env: Record<string, string>
  /** 生效超时毫秒 */
  timeoutMs: number
}

/** 校验选项 */
export interface LaunchValidationOptions {
  /** 允许的提供方列表 */
  providers: readonly LaunchProviderPolicy[]
  /** 缺省工作目录 */
  defaultCwd: string
  /** 缺省超时毫秒 */
  defaultTimeoutMs?: number
}

/** 启动校验错误码 */
export type LaunchErrorCode =
  | 'invalid-request'
  | 'unknown-provider'
  | 'unauthorized-command'
  | 'invalid-command'
  | 'invalid-args'
  | 'shell-injection'
  | 'invalid-cwd'
  | 'invalid-env'
  | 'timeout-out-of-range'

/** 启动校验错误 */
export class LaunchRequestError extends Error {
  /** 错误码 */
  readonly code: LaunchErrorCode
  /** 出错字段 */
  readonly field: string

  constructor(code: LaunchErrorCode, field: string, message: string) {
    super(message)
    this.name = 'LaunchRequestError'
    this.code = code
    this.field = field
  }
}
