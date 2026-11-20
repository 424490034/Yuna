// info 终端启动公共类型：提供方规格、探测结果、命令解析与不可用原因

/** 内置终端提供方标识 */
export type TerminalProviderId = 'wt' | 'powershell' | 'cmd' | 'bash' | 'zsh' | 'sh' | 'tmux'

/** 终端平台分类 */
export type TerminalPlatform = 'win32' | 'posix'

/** 提供方不可用原因 */
export type TerminalProviderUnavailableReason =
  | 'unsupported-platform'
  | 'executable-not-found'
  | 'executable-not-executable'
  | 'invalid-override'
  | 'cwd-invalid'
  | 'cwd-missing'
  | 'cwd-not-directory'
  | 'unknown-provider'
  | 'no-provider-available'

/** 终端提供方规格 */
export interface TerminalProviderSpec {
  /** 提供方 id */
  id: string
  /** 支持的平台分类 */
  platforms: readonly TerminalPlatform[]
  /** 可执行文件名或绝对路径候选 */
  executables: readonly string[]
  /** 由工作目录构造参数列表 */
  buildArgs: (cwd: string) => string[]
}

/** 提供方探测选项 */
export interface TerminalProviderDetectOptions {
  /** 目标平台（缺省取当前进程平台） */
  platform?: NodeJS.Platform
  /** 用于 PATH/PATHEXT 查询的环境变量 */
  env?: NodeJS.ProcessEnv
  /** 追加的显式搜索目录（优先于 PATH） */
  searchDirs?: readonly string[]
  /** 自定义提供方规格（缺省使用内置规格） */
  specs?: readonly TerminalProviderSpec[]
  /** 按提供方 id 指定绝对可执行路径 */
  executableOverrides?: Readonly<Partial<Record<string, string>>>
}

/** 单个提供方探测结果 */
export interface TerminalProviderAvailability {
  /** 提供方 id */
  id: string
  /** 目标平台分类 */
  platform: TerminalPlatform
  /** 是否可用 */
  available: boolean
  /** 解析后的绝对可执行路径 */
  executable: string | null
  /** 不可用原因 */
  reason?: TerminalProviderUnavailableReason
  /** 可读说明 */
  detail: string
}

/** 命令解析选项 */
export interface TerminalLaunchResolveOptions extends TerminalProviderDetectOptions {
  /** 显式指定提供方 id */
  providerId?: string
  /** 待校验的工作目录 */
  cwd: string
}

/** 构造完成的终端启动命令 */
export interface TerminalLaunchCommand {
  /** 提供方 id */
  providerId: string
  /** 绝对可执行路径 */
  executable: string
  /** 无 Shell 拼接的参数数组 */
  args: string[]
  /** 已校验的工作目录 */
  cwd: string
}

/** 工作目录校验结果 */
export interface TerminalCwdValidation {
  /** 是否有效 */
  valid: boolean
  /** 归一化后的绝对路径 */
  cwd: string | null
  /** 无效原因 */
  reason?: TerminalProviderUnavailableReason
  /** 可读说明 */
  detail: string
}

/** 命令解析成功或失败结果 */
export type TerminalLaunchResolution =
  | { available: true; command: TerminalLaunchCommand }
  | {
      /** 固定失败标志 */
      available: false
      /** 目标或已选提供方 id */
      providerId: string | null
      /** 不可用原因 */
      reason: TerminalProviderUnavailableReason
      /** 可读说明 */
      detail: string
    }
