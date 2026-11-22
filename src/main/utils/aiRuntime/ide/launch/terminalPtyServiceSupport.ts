// info PTY 服务辅助：启动请求解析、错误映射、快照转换与失败结果构造

import { SubprocessSecurityError } from '../../../subprocess/subprocessSecurityTypes'
import type { TerminalPtySession } from './terminalPtySessionCore'
import { TerminalPtyError } from './terminalPtyTypes'
import type { TerminalProviderUnavailableReason } from './terminalLaunchTypes'
import type {
  TerminalPtyServiceErrorCode,
  TerminalPtyServiceFailure,
  TerminalPtySessionSnapshot,
} from './terminalPtyServiceTypes'

/** 解析后的启动请求 */
export interface ParsedTerminalPtyStartRequest {
  /** 会话 id */
  sessionId?: string
  /** 提供方 id */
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

/** 解析结果 */
export type ParseTerminalPtyStartResult =
  | { valid: true; request: ParsedTerminalPtyStartRequest }
  | { valid: false; failure: TerminalPtyServiceFailure }

// 判断值是否为普通对象
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

// 判断可选字段是否为空字符串
function isOptionalNonEmptyString(value: unknown): boolean {
  return value === undefined || (typeof value === 'string' && value.trim().length > 0)
}

// 判断可选尺寸是否为正整数
function isOptionalPositiveInteger(value: unknown): boolean {
  return value === undefined || (typeof value === 'number' && Number.isInteger(value) && value > 0)
}

// 构造失败结果
export function createPtyServiceFailure(
  code: TerminalPtyServiceErrorCode,
  message: string,
  options: { reason?: TerminalProviderUnavailableReason; sessionId?: string } = {},
): TerminalPtyServiceFailure {
  return { ok: false, code, message, reason: options.reason, sessionId: options.sessionId }
}

// 解析并校验启动请求
export function parseTerminalPtyStartRequest(input: unknown): ParseTerminalPtyStartResult {
  if (!isRecord(input)) {
    return { valid: false, failure: createPtyServiceFailure('invalid-request', '启动请求必须是对象') }
  }
  if (
    !isOptionalNonEmptyString(input.sessionId) ||
    !isOptionalNonEmptyString(input.providerId) ||
    !isOptionalNonEmptyString(input.cwd)
  ) {
    return {
      valid: false,
      failure: createPtyServiceFailure('invalid-request', '会话、提供方与目录必须是非空字符串'),
    }
  }
  if (
    input.ownerId !== undefined &&
    input.ownerId !== null &&
    (typeof input.ownerId !== 'string' || input.ownerId.trim().length === 0)
  ) {
    return { valid: false, failure: createPtyServiceFailure('invalid-request', '归属标识必须是非空字符串或 null') }
  }
  if (input.env !== undefined && !isRecord(input.env)) {
    return { valid: false, failure: createPtyServiceFailure('invalid-request', '环境变量必须是对象') }
  }
  if (!isOptionalPositiveInteger(input.cols) || !isOptionalPositiveInteger(input.rows)) {
    return { valid: false, failure: createPtyServiceFailure('invalid-request', '列数与行数必须是正整数') }
  }
  return {
    valid: true,
    request: {
      sessionId: typeof input.sessionId === 'string' ? input.sessionId : undefined,
      providerId: typeof input.providerId === 'string' ? input.providerId : undefined,
      cwd: typeof input.cwd === 'string' ? input.cwd : undefined,
      env: isRecord(input.env) ? input.env : undefined,
      cols: typeof input.cols === 'number' ? input.cols : undefined,
      rows: typeof input.rows === 'number' ? input.rows : undefined,
      ownerId:
        input.ownerId === null ? null : typeof input.ownerId === 'string' ? input.ownerId : undefined,
    },
  }
}

// 将提供方解析失败映射为服务失败
export function mapPtyResolutionFailure(
  reason: TerminalProviderUnavailableReason,
  detail: string,
  sessionId?: string,
): TerminalPtyServiceFailure {
  if (reason === 'unknown-provider') {
    return createPtyServiceFailure('unknown-provider', detail, { reason, sessionId })
  }
  if (reason === 'cwd-invalid' || reason === 'cwd-missing' || reason === 'cwd-not-directory') {
    return createPtyServiceFailure('invalid-cwd', detail, { reason, sessionId })
  }
  return createPtyServiceFailure('provider-unavailable', detail, { reason, sessionId })
}

// 将启动异常映射为服务失败
export function mapPtyStartError(error: unknown, sessionId?: string): TerminalPtyServiceFailure {
  if (error instanceof SubprocessSecurityError) {
    return createPtyServiceFailure('security-rejected', error.message, { sessionId })
  }
  if (error instanceof TerminalPtyError) {
    // 核心错误对应的服务错误码
    const code: TerminalPtyServiceErrorCode =
      error.code === 'invalid-cwd'
        ? 'invalid-cwd'
        : error.code === 'spawn-failed'
          ? 'spawn-failed'
          : 'invalid-request'
    return createPtyServiceFailure(code, error.message, { sessionId })
  }
  // 未知异常文本
  const message = error instanceof Error ? error.message : String(error)
  return createPtyServiceFailure('spawn-failed', message, { sessionId })
}

// 转换宿主服务快照
export function toPtyServiceSnapshot(
  session: TerminalPtySession,
  ownerId: string | null,
): TerminalPtySessionSnapshot {
  return { ...session.status(), ownerId }
}
