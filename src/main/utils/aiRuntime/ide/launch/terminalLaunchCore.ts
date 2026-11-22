// info 终端启动核心：平台提供方规格、PATH 探测、显式覆盖、目录校验与无 Shell 拼接的命令构造

import path from 'node:path'

import type {
  TerminalLaunchResolution,
  TerminalLaunchResolveOptions,
  TerminalPlatform,
  TerminalProviderAvailability,
  TerminalProviderDetectOptions,
  TerminalProviderSpec,
  TerminalProviderUnavailableReason,
} from './terminalLaunchTypes'
import { BUILTIN_TERMINAL_PROVIDER_SPECS } from './terminalLaunchSpecs'
import { lookupExecutable, validateTerminalCwd } from './terminalLaunchSupport'

export { BUILTIN_TERMINAL_PROVIDER_SPECS } from './terminalLaunchSpecs'
export { validateTerminalCwd } from './terminalLaunchSupport'
export type {
  TerminalCwdValidation,
  TerminalLaunchCommand,
  TerminalLaunchResolution,
  TerminalLaunchResolveOptions,
  TerminalPlatform,
  TerminalProviderAvailability,
  TerminalProviderDetectOptions,
  TerminalProviderId,
  TerminalProviderSpec,
  TerminalProviderUnavailableReason,
} from './terminalLaunchTypes'

/** 内部归一化探测选项 */
interface NormalizedDetectOptions {
  /** 目标平台分类 */
  platform: TerminalPlatform
  /** 查询环境变量 */
  env: NodeJS.ProcessEnv
  /** 显式搜索目录 */
  searchDirs?: readonly string[]
  /** 显式可执行覆盖 */
  executableOverrides?: Readonly<Partial<Record<string, string>>>
}

// 将进程平台映射为终端平台分类
export function toTerminalPlatform(platform: NodeJS.Platform): TerminalPlatform {
  return platform === 'win32' ? 'win32' : 'posix'
}

// 构造不可用探测结果
function unavailable(
  specId: string,
  platform: TerminalPlatform,
  reason: TerminalProviderUnavailableReason,
  detail: string,
): TerminalProviderAvailability {
  return { id: specId, platform, available: false, executable: null, reason, detail }
}

// 探测单个提供方规格
function detectProvider(
  spec: TerminalProviderSpec,
  options: NormalizedDetectOptions,
): TerminalProviderAvailability {
  if (!spec.platforms.includes(options.platform)) {
    return unavailable(
      spec.id,
      options.platform,
      'unsupported-platform',
      `提供方 ${spec.id} 不支持当前平台：${options.platform}`,
    )
  }
  // 显式可执行覆盖
  const override = options.executableOverrides?.[spec.id]
  if (override !== undefined) {
    if (override.trim().length === 0 || !path.isAbsolute(override)) {
      return unavailable(
        spec.id,
        options.platform,
        'invalid-override',
        `提供方 ${spec.id} 的显式可执行路径必须是绝对路径`,
      )
    }
    // 覆盖路径查询结果
    const result = lookupExecutable(override, {
      platform: options.platform,
      env: options.env,
      searchDirs: options.searchDirs,
    })
    if (result.executable === null) {
      return unavailable(
        spec.id,
        options.platform,
        'invalid-override',
        `提供方 ${spec.id} 的显式可执行路径不可用：${override}`,
      )
    }
    return {
      id: spec.id,
      platform: options.platform,
      available: true,
      executable: result.executable,
      detail: result.detail,
    }
  }
  // 最近一次候选失败原因
  let lastFailure: { reason?: TerminalProviderUnavailableReason; detail: string } | undefined
  for (const name of spec.executables) {
    // 当前候选查询结果
    const result = lookupExecutable(name, {
      platform: options.platform,
      env: options.env,
      searchDirs: options.searchDirs,
    })
    if (result.executable !== null) {
      return {
        id: spec.id,
        platform: options.platform,
        available: true,
        executable: result.executable,
        detail: result.detail,
      }
    }
    lastFailure = result
  }
  return unavailable(
    spec.id,
    options.platform,
    lastFailure?.reason ?? 'executable-not-found',
    lastFailure?.detail ?? `未找到提供方 ${spec.id} 的可执行文件`,
  )
}

// 探测全部终端提供方
export function detectTerminalProviders(
  options: TerminalProviderDetectOptions = {},
): TerminalProviderAvailability[] {
  // 归一化后的探测选项
  const normalized: NormalizedDetectOptions = {
    platform: toTerminalPlatform(options.platform ?? process.platform),
    env: options.env ?? process.env,
    searchDirs: options.searchDirs,
    executableOverrides: options.executableOverrides,
  }
  return (options.specs ?? BUILTIN_TERMINAL_PROVIDER_SPECS).map((spec) =>
    detectProvider(spec, normalized),
  )
}

// 由探测结果构造带工作目录校验的启动命令
function buildCommand(
  detection: TerminalProviderAvailability,
  specs: readonly TerminalProviderSpec[],
  rawCwd: string,
): TerminalLaunchResolution {
  // 命中的提供方规格
  const spec = specs.find((item) => item.id === detection.id)
  if (!spec || detection.executable === null) {
    return {
      available: false,
      providerId: detection.id,
      reason: 'unknown-provider',
      detail: `无法构造提供方命令：${detection.id}`,
    }
  }
  // 工作目录校验结果
  const cwdResult = validateTerminalCwd(rawCwd)
  if (!cwdResult.valid || cwdResult.cwd === null) {
    return {
      available: false,
      providerId: detection.id,
      reason: cwdResult.reason ?? 'cwd-invalid',
      detail: cwdResult.detail,
    }
  }
  return {
    available: true,
    command: {
      providerId: spec.id,
      executable: detection.executable,
      args: spec.buildArgs(cwdResult.cwd),
      cwd: cwdResult.cwd,
    },
  }
}

// 解析显式或自动选择的终端启动命令
export function resolveTerminalLaunchCommand(
  options: TerminalLaunchResolveOptions,
): TerminalLaunchResolution {
  // 生效的提供方规格
  const specs = options.specs ?? BUILTIN_TERMINAL_PROVIDER_SPECS
  // 全部探测结果
  const detections = detectTerminalProviders(options)
  if (options.providerId !== undefined) {
    // 显式指定的探测结果
    const detection = detections.find((item) => item.id === options.providerId)
    if (!detection) {
      return {
        available: false,
        providerId: options.providerId,
        reason: 'unknown-provider',
        detail: `未知的终端提供方：${options.providerId}`,
      }
    }
    if (!detection.available || detection.executable === null) {
      return {
        available: false,
        providerId: detection.id,
        reason: detection.reason ?? 'executable-not-found',
        detail: detection.detail,
      }
    }
    return buildCommand(detection, specs, options.cwd)
  }
  // 首个可用探测结果
  const detection = detections.find((item) => item.available && item.executable !== null)
  if (!detection) {
    return {
      available: false,
      providerId: null,
      reason: 'no-provider-available',
      detail: `没有可用的终端提供方：${detections
        .map((item) => `${item.id}=${item.reason ?? 'unknown'}`)
        .join('；')}`,
    }
  }
  return buildCommand(detection, specs, options.cwd)
}
