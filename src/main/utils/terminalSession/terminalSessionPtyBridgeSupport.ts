// info 终端会话 PTY 桥接支撑：快照映射、错误翻译与输出截断

import type {
  TerminalPtyServiceFailure,
  TerminalPtySessionSnapshot,
} from '../aiRuntime/ide/launch/terminalPtyServiceCore'
import {
  TERMINAL_SESSION_PTY_ERROR_CODE_MAP,
  mapTerminalSessionPtyStatus,
  type TerminalSessionPtyErrorCode,
  type TerminalSessionPtyFailure,
  type TerminalSessionPtySnapshot,
} from './terminalSessionPtyBridgeTypes'

/** 输出读取默认上限字符数 */
export const DEFAULT_TERMINAL_SESSION_PTY_OUTPUT_CHARS = 16_384

/** 输出读取最小上限字符数 */
const MIN_TERMINAL_SESSION_PTY_OUTPUT_CHARS = 1

/** 输出读取最大上限字符数 */
const MAX_TERMINAL_SESSION_PTY_OUTPUT_CHARS = 256 * 1024

/** 翻译 PTY 服务错误码 */
export function translateTerminalSessionPtyErrorCode(
  code: TerminalPtyServiceFailure['code'],
): TerminalSessionPtyErrorCode {
  return TERMINAL_SESSION_PTY_ERROR_CODE_MAP[code]
}

/** 翻译 PTY 服务失败结果 */
export function translateTerminalSessionPtyFailure(
  failure: TerminalPtyServiceFailure,
): TerminalSessionPtyFailure {
  return {
    ok: false,
    code: translateTerminalSessionPtyErrorCode(failure.code),
    message: failure.message,
    sessionId: failure.sessionId,
  }
}

/** 创建桥接失败结果 */
export function createTerminalSessionPtyFailure(
  code: TerminalSessionPtyErrorCode,
  message: string,
  sessionId?: string,
): TerminalSessionPtyFailure {
  return { ok: false, code, message, sessionId }
}

/** 将 PTY 会话快照映射为桥接快照 */
export function toTerminalSessionPtySnapshot(
  snapshot: TerminalPtySessionSnapshot,
): TerminalSessionPtySnapshot {
  return {
    sessionId: snapshot.sessionId,
    pid: snapshot.pid,
    cwd: snapshot.cwd,
    status: mapTerminalSessionPtyStatus(snapshot.status),
    output: snapshot.output,
    exitCode: snapshot.exitCode,
    signal: snapshot.signal,
    ownerId: snapshot.ownerId,
    providerId: snapshot.providerId,
    cols: snapshot.cols,
    rows: snapshot.rows,
  }
}

/** 归一化输出读取上限 */
export function normalizeTerminalSessionPtyOutputLimit(maxChars: number | undefined): number {
  if (maxChars === undefined || !Number.isFinite(maxChars)) {
    return DEFAULT_TERMINAL_SESSION_PTY_OUTPUT_CHARS
  }
  // 向下取整后的请求上限
  const limit = Math.floor(maxChars)
  return Math.min(
    MAX_TERMINAL_SESSION_PTY_OUTPUT_CHARS,
    Math.max(MIN_TERMINAL_SESSION_PTY_OUTPUT_CHARS, limit),
  )
}

/** 从输出尾部截取指定长度 */
export function sliceTerminalSessionPtyOutput(
  output: string,
  limit: number,
): { output: string; truncated: boolean } {
  if (output.length <= limit) {
    return { output, truncated: false }
  }
  return { output: output.slice(output.length - limit), truncated: true }
}

/** 将未知异常翻译为桥接失败 */
export function translateTerminalSessionPtyException(
  error: unknown,
  sessionId?: string,
): TerminalSessionPtyFailure {
  // 可读异常说明
  const message = error instanceof Error ? error.message : String(error)
  return createTerminalSessionPtyFailure('unexpected-error', message, sessionId)
}
