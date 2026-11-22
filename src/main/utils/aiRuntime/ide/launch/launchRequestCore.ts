// info 启动请求校验核心：终端/应用提供方白名单、参数与环境归一化、注入字符拦截与超时限制

import path from 'node:path'

import {
  DEFAULT_LAUNCH_TIMEOUT_MS,
  DEFAULT_MAX_LAUNCH_ARGS,
  DEFAULT_MAX_LAUNCH_TIMEOUT_MS,
  LaunchRequestError,
  type LaunchErrorCode,
  type LaunchValidationOptions,
  type NormalizedLaunchRequest,
} from './launchTypes'

export {
  DEFAULT_LAUNCH_TIMEOUT_MS,
  DEFAULT_MAX_LAUNCH_ARGS,
  DEFAULT_MAX_LAUNCH_TIMEOUT_MS,
  LaunchRequestError,
} from './launchTypes'
export type {
  LaunchErrorCode,
  LaunchProviderKind,
  LaunchProviderPolicy,
  LaunchRequestInput,
  LaunchValidationOptions,
  NormalizedLaunchRequest,
} from './launchTypes'

/** 禁止出现在命令/参数/目录中的 Shell 元字符 */
const SHELL_METACHARACTER = /[;|&`<>]|\$\(/u

/** 环境变量名格式 */
const ENV_KEY = /^[A-Za-z_][A-Za-z0-9_]*$/

/** 禁止注入的危险环境变量 */
const FORBIDDEN_ENV_KEYS = new Set([
  'NODE_OPTIONS',
  'LD_PRELOAD',
  'DYLD_INSERT_LIBRARIES',
  'BASH_ENV',
  'ENV',
])

/** 抛出校验错误 */
function fail(code: LaunchErrorCode, field: string, message: string): never {
  throw new LaunchRequestError(code, field, message)
}

/** 断言对象输入 */
function assertRecord(value: unknown): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    fail('invalid-request', 'request', '启动请求必须是对象')
  }
  return value as Record<string, unknown>
}

/** 判断文本是否包含控制字符 */
function hasControlCharacter(value: string): boolean {
  for (const char of value) {
    const code = char.codePointAt(0) ?? 0
    if (code <= 0x1f || (code >= 0x7f && code <= 0x9f)) {
      return true
    }
  }
  return false
}

/** 拒绝含 Shell 元字符或控制字符的文本 */
function assertSafeText(value: string, field: string): void {
  if (hasControlCharacter(value) || SHELL_METACHARACTER.test(value)) {
    fail('shell-injection', field, `${field} 包含不允许的 Shell 元字符`)
  }
}

/** 判断命令是否命中提供方白名单 */
function commandAllowed(command: string, executable: string): boolean {
  const normalize = (value: string): string =>
    process.platform === 'win32' ? path.basename(value).toLowerCase() : path.basename(value)
  return command === executable || normalize(command) === normalize(executable)
}

/** 归一化参数列表 */
function normalizeArgs(raw: unknown, maxArgs: number): string[] {
  if (raw === undefined) {
    return []
  }
  if (!Array.isArray(raw)) {
    fail('invalid-args', 'args', '参数必须是字符串数组')
  }
  if (raw.length > maxArgs) {
    fail('invalid-args', 'args', `参数数量超过上限（${raw.length} > ${maxArgs}）`)
  }
  return raw.map((item) => {
    if (typeof item !== 'string' || item.includes('\0')) {
      fail('invalid-args', 'args', '参数必须是合法的字符串')
    }
    assertSafeText(item, 'args')
    return item
  })
}

/** 归一化工作目录 */
function normalizeCwd(raw: unknown, fallback: string): string {
  const value = raw === undefined ? fallback : raw
  if (typeof value !== 'string' || value.length === 0 || value.includes('\0')) {
    fail('invalid-cwd', 'cwd', '工作目录必须是非空字符串')
  }
  assertSafeText(value, 'cwd')
  if (!path.isAbsolute(value)) {
    fail('invalid-cwd', 'cwd', '工作目录必须是绝对路径')
  }
  return path.normalize(value)
}

/** 归一化环境变量 */
function normalizeEnv(raw: unknown): Record<string, string> {
  if (raw === undefined) {
    return {}
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    fail('invalid-env', 'env', '环境变量必须是对象')
  }
  const result: Record<string, string> = {}
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (!ENV_KEY.test(key)) {
      fail('invalid-env', 'env', `环境变量名非法：${key}`)
    }
    if (FORBIDDEN_ENV_KEYS.has(key.toUpperCase())) {
      fail('invalid-env', 'env', `环境变量被禁止：${key}`)
    }
    if (value === undefined || value === null) {
      continue
    }
    if (typeof value !== 'string' && typeof value !== 'number' && typeof value !== 'boolean') {
      fail('invalid-env', 'env', `环境变量值类型非法：${key}`)
    }
    const text = String(value)
    if (text.includes('\0')) {
      fail('invalid-env', 'env', `环境变量值包含空字符：${key}`)
    }
    result[key] = text
  }
  return result
}

/** 归一化超时毫秒 */
function normalizeTimeout(raw: unknown, fallback: number, maxTimeoutMs: number): number {
  if (raw === undefined) {
    return Math.min(fallback, maxTimeoutMs)
  }
  if (typeof raw !== 'number' || !Number.isFinite(raw) || !Number.isInteger(raw) || raw <= 0) {
    fail('timeout-out-of-range', 'timeoutMs', '超时必须是正整数毫秒')
  }
  if (raw > maxTimeoutMs) {
    fail('timeout-out-of-range', 'timeoutMs', `超时超过提供方上限（${raw} > ${maxTimeoutMs}）`)
  }
  return raw
}

/** 校验并归一化启动请求 */
export function validateLaunchRequest(
  input: unknown,
  options: LaunchValidationOptions,
): NormalizedLaunchRequest {
  const request = assertRecord(input)
  const providerId = request.providerId
  if (typeof providerId !== 'string' || providerId.length === 0) {
    fail('invalid-request', 'providerId', '提供方 id 必须是非空字符串')
  }
  const provider = options.providers.find((item) => item.id === providerId)
  if (!provider) {
    fail('unknown-provider', 'providerId', `未知的启动提供方：${providerId}`)
  }
  const command = request.command
  if (typeof command !== 'string' || command.length === 0 || command.includes('\0')) {
    fail('invalid-command', 'command', '命令必须是非空字符串')
  }
  assertSafeText(command, 'command')
  if (!commandAllowed(command, provider.executable)) {
    fail('unauthorized-command', 'command', `命令不在提供方白名单内：${command}`)
  }
  const maxArgs = provider.maxArgs ?? DEFAULT_MAX_LAUNCH_ARGS
  const maxTimeoutMs = provider.maxTimeoutMs ?? DEFAULT_MAX_LAUNCH_TIMEOUT_MS
  return {
    providerId,
    kind: provider.kind,
    command,
    args: normalizeArgs(request.args, maxArgs),
    cwd: normalizeCwd(request.cwd, options.defaultCwd),
    env: normalizeEnv(request.env),
    timeoutMs: normalizeTimeout(
      request.timeoutMs,
      options.defaultTimeoutMs ?? DEFAULT_LAUNCH_TIMEOUT_MS,
      maxTimeoutMs,
    ),
  }
}
