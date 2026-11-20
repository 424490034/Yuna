// info 终端启动服务辅助：请求解析、失败结果构造与底层错误映射

import { SubprocessSecurityError } from '../../../subprocess/subprocessSecurityCore'
import { LaunchBrokerError, LaunchRequestError } from './launchBrokerCore'
import type {
  TerminalLaunchFailure,
  TerminalLaunchServiceErrorCode,
} from './terminalLaunchServiceTypes'
import type { TerminalProviderUnavailableReason } from './terminalLaunchTypes'

/** 解析后的启动请求 */
export interface ParsedTerminalLaunchRequest {
  /** 提供方 id */
  providerId?: string
  /** 工作目录 */
  cwd?: string
  /** 环境变量对象 */
  env?: Record<string, unknown>
  /** 超时毫秒 */
  timeoutMs?: number
  /** 启动标识 */
  launchId?: string
}

/** 请求解析结果 */
export type ParseTerminalLaunchRequestResult =
  | { valid: true; request: ParsedTerminalLaunchRequest }
  | { valid: false; failure: TerminalLaunchFailure }

// 判断值是否为普通对象
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

// 判断可选字符串字段是否合法
function isOptionalNonEmptyString(value: unknown): boolean {
  return value === undefined || (typeof value === 'string' && value.trim().length > 0)
}

// 构造失败结果
export function createLaunchFailure(
  code: TerminalLaunchServiceErrorCode,
  message: string,
  options: {
    /** 提供方不可用原因 */
    reason?: TerminalProviderUnavailableReason
    /** 关联启动标识 */
    launchId?: string
  } = {},
): TerminalLaunchFailure {
  return { ok: false, code, message, reason: options.reason, launchId: options.launchId }
}

// 解析并校验启动请求
export function parseTerminalLaunchRequest(input: unknown): ParseTerminalLaunchRequestResult {
  if (!isRecord(input)) {
    return {
      valid: false,
      failure: createLaunchFailure('invalid-request', '启动请求必须是对象'),
    }
  }
  if (
    !isOptionalNonEmptyString(input.providerId) ||
    !isOptionalNonEmptyString(input.cwd) ||
    !isOptionalNonEmptyString(input.launchId)
  ) {
    return {
      valid: false,
      failure: createLaunchFailure('invalid-request', '提供方、工作目录与启动标识必须是非空字符串'),
    }
  }
  if (input.env !== undefined && !isRecord(input.env)) {
    return {
      valid: false,
      failure: createLaunchFailure('invalid-request', '环境变量必须是对象'),
    }
  }
  if (
    input.timeoutMs !== undefined &&
    (typeof input.timeoutMs !== 'number' || !Number.isFinite(input.timeoutMs))
  ) {
    return {
      valid: false,
      failure: createLaunchFailure('invalid-request', '超时必须是数字毫秒'),
    }
  }
  return {
    valid: true,
    request: {
      providerId: typeof input.providerId === 'string' ? input.providerId : undefined,
      cwd: typeof input.cwd === 'string' ? input.cwd : undefined,
      env: isRecord(input.env) ? input.env : undefined,
      timeoutMs: typeof input.timeoutMs === 'number' ? input.timeoutMs : undefined,
      launchId: typeof input.launchId === 'string' ? input.launchId : undefined,
    },
  }
}

// 将命令解析失败映射为服务失败结果
export function mapResolutionFailure(
  reason: TerminalProviderUnavailableReason,
  detail: string,
): TerminalLaunchFailure {
  if (reason === 'unknown-provider') {
    return createLaunchFailure('unknown-provider', detail, { reason })
  }
  if (reason === 'cwd-invalid' || reason === 'cwd-missing' || reason === 'cwd-not-directory') {
    return createLaunchFailure('invalid-cwd', detail, { reason })
  }
  return createLaunchFailure('provider-unavailable', detail, { reason })
}

// 将底层启动错误映射为服务失败结果
export function mapLaunchError(error: unknown, launchId: string): TerminalLaunchFailure {
  if (error instanceof SubprocessSecurityError) {
    return createLaunchFailure('security-rejected', error.message, { launchId })
  }
  if (error instanceof LaunchRequestError) {
    // 请求校验错误映射后的失败码
    const code: TerminalLaunchServiceErrorCode =
      error.code === 'unknown-provider'
        ? 'unknown-provider'
        : error.code === 'invalid-cwd'
          ? 'invalid-cwd'
          : 'invalid-request'
    return createLaunchFailure(code, error.message, { launchId })
  }
  if (error instanceof LaunchBrokerError) {
    // 启动代理错误映射后的失败码
    const code: TerminalLaunchServiceErrorCode =
      error.code === 'unsupported-provider'
        ? 'provider-unavailable'
        : error.code === 'invalid-process-id'
          ? 'invalid-request'
          : 'spawn-failed'
    return createLaunchFailure(code, error.message, { launchId })
  }
  // 归一化后的未知错误说明
  const message = error instanceof Error ? error.message : String(error)
  return createLaunchFailure('spawn-failed', message, { launchId })
}
