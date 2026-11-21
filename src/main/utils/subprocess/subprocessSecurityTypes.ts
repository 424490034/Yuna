// info 子进程安全配置、默认值、失败码与结构化错误定义

/** 默认消息字节上限（1 MiB） */
export const DEFAULT_SUBPROCESS_MESSAGE_BYTES = 1024 * 1024

/** 默认认证握手超时（5 秒） */
export const DEFAULT_SUBPROCESS_AUTH_TIMEOUT_MS = 5_000

/** 默认请求 id 最大长度 */
export const DEFAULT_MAX_REQUEST_ID_LENGTH = 128

/** 始终拒绝的危险环境变量名 */
export const FORBIDDEN_ENVIRONMENT_KEYS: readonly string[] = [
  'NODE_OPTIONS',
  'LD_PRELOAD',
  'DYLD_INSERT_LIBRARIES',
  'BASH_ENV',
  'ENV',
]

/** 子进程安全失败码 */
export type SubprocessSecurityErrorCode =
  | 'invalid-options'
  | 'env-denied'
  | 'invalid-cwd'
  | 'cwd-missing'
  | 'cwd-outside-roots'
  | 'message-too-large'
  | 'auth-missing'
  | 'auth-invalid'
  | 'invalid-request-id'
  | 'shell-injection'
  | 'invalid-payload'

/** 子进程安全错误 */
export class SubprocessSecurityError extends Error {
  /** 失败码 */
  readonly code: SubprocessSecurityErrorCode
  /** 出错字段 */
  readonly field: string

  constructor(code: SubprocessSecurityErrorCode, field: string, message: string) {
    super(message)
    this.name = 'SubprocessSecurityError'
    this.code = code
    this.field = field
  }
}

/** 子进程安全选项 */
export interface SubprocessSecurityOptions {
  /** 环境变量允许列表（设置后仅保留命中项） */
  envAllowlist?: readonly string[]
  /** 环境变量拒绝列表（始终叠加危险变量） */
  envDenylist?: readonly string[]
  /** 允许的工作目录根集合 */
  allowedCwdRoots?: readonly string[]
  /** 是否要求工作目录存在（缺省 true） */
  requireCwdExists?: boolean
  /** 消息字节上限（缺省 1 MiB） */
  maxMessageBytes?: number
  /** 认证令牌（设置后默认要求握手） */
  authToken?: string
  /** 是否强制认证握手（缺省由令牌是否存在决定） */
  requireAuth?: boolean
  /** 是否拒绝 Shell 元字符（缺省 true） */
  rejectShellMetacharacters?: boolean
  /** 请求 id 最大长度（缺省 128） */
  maxRequestIdLength?: number
  /** 是否启用进程树终止（缺省 true） */
  terminateTree?: boolean
  /** 认证握手超时毫秒（缺省 5 秒） */
  handshakeTimeoutMs?: number
}

/** 启动前校验输入 */
export interface SpawnValidationInput {
  /** 可执行命令 */
  command: string
  /** 参数列表 */
  args?: readonly string[]
  /** 工作目录 */
  cwd?: string
}

/** 工作目录校验输入 */
export interface WorkingDirectoryValidationInput {
  /** 待校验目录 */
  cwd: string
  /** 允许根集合 */
  allowedRoots?: readonly string[]
  /** 是否要求目录存在 */
  requireExists?: boolean
}

/** 进程树终止输入 */
export interface ProcessTreeTerminationInput {
  /** 目标进程 id */
  pid: number | undefined
  /** 终止信号 */
  signal: NodeJS.Signals
  /** 是否已创建独立进程组 */
  detachedGroup: boolean
  /** 顶层进程兜底终止 */
  fallback: (signal: NodeJS.Signals) => void
}
