// info PTY 会话校验辅助：命令、参数、目录、环境、会话 id 与尺寸归一化
import { randomUUID } from 'node:crypto'
import path from 'node:path'
import {
  TerminalPtyError, type PtySnapshotInput, type TerminalPtyCommand, type TerminalPtyProcess,
  type TerminalPtySnapshot,
} from './terminalPtyTypes'
import { validateTerminalCwd } from './terminalLaunchSupport'
import { FORBIDDEN_ENVIRONMENT_KEYS } from '../../../subprocess/subprocessSecurityTypes'
/** 会话 id 允许字符 */
const SESSION_ID_PATTERN = /^[A-Za-z0-9._:-]+$/u
/** 环境变量名格式 */
const ENV_KEY_PATTERN = /^[A-Za-z_][A-Za-z0-9_]*$/u
/** 始终禁止的环境变量键 */
const FORBIDDEN_ENV_KEYS = new Set(FORBIDDEN_ENVIRONMENT_KEYS.map((key) => key.toUpperCase()))
/** 会话 id 最大长度 */
const SESSION_ID_MAX_LENGTH = 128
// 判断文本是否包含控制字符
function hasControlCharacter(value: string): boolean {
  for (const char of value) {
    const code = char.codePointAt(0) ?? 0
    if (code <= 0x1f || (code >= 0x7f && code <= 0x9f)) {
      return true
    }
  }
  return false
}
// 断言命令或参数不含控制字符
function assertPlainText(value: string, field: string, code: 'invalid-command' | 'invalid-args'): void {
  if (value.includes('\0') || hasControlCharacter(value)) {
    throw new TerminalPtyError(code, `${field} 不能包含控制字符`)
  }
}
// 归一化并校验会话 id
export function normalizePtySessionId(raw: string | undefined): string {
  if (raw === undefined) {
    return `terminal-pty-${randomUUID()}`
  }
  if (
    typeof raw !== 'string' ||
    raw.length === 0 ||
    raw.length > SESSION_ID_MAX_LENGTH ||
    !SESSION_ID_PATTERN.test(raw)
  ) {
    throw new TerminalPtyError('invalid-session-id', `会话 id 非法：${String(raw)}`)
  }
  return raw
}
// 归一化并校验启动命令
export function normalizePtyCommand(command: TerminalPtyCommand): TerminalPtyCommand {
  if (!command || typeof command.providerId !== 'string' || command.providerId.length === 0) {
    throw new TerminalPtyError('invalid-command', '提供方 id 必须是非空字符串')
  }
  if (
    typeof command.executable !== 'string' ||
    command.executable.length === 0 ||
    !path.isAbsolute(command.executable)
  ) {
    throw new TerminalPtyError('invalid-command', '可执行文件必须是绝对路径')
  }
  assertPlainText(command.executable, '可执行文件', 'invalid-command')
  if (!Array.isArray(command.args)) {
    throw new TerminalPtyError('invalid-args', '启动参数必须是字符串数组')
  }
  for (const arg of command.args) {
    if (typeof arg !== 'string') {
      throw new TerminalPtyError('invalid-args', '启动参数必须是字符串')
    }
    assertPlainText(arg, '启动参数', 'invalid-args')
  }
  // 目录校验结果
  const cwdResult = validateTerminalCwd(command.cwd)
  if (!cwdResult.valid || cwdResult.cwd === null) {
    throw new TerminalPtyError('invalid-cwd', cwdResult.detail)
  }
  return {
    providerId: command.providerId,
    executable: command.executable,
    args: [...command.args],
    cwd: cwdResult.cwd,
  }
}
// 归一化并校验显式环境变量
export function normalizePtyEnvironment(
  input: Record<string, unknown> | undefined,
): Record<string, string | undefined> {
  if (input === undefined) {
    return {}
  }
  if (typeof input !== 'object' || input === null || Array.isArray(input)) {
    throw new TerminalPtyError('invalid-env', '环境变量必须是对象')
  }
  // 归一化后的环境变量
  const result: Record<string, string | undefined> = {}
  for (const [key, value] of Object.entries(input)) {
    if (!ENV_KEY_PATTERN.test(key)) {
      throw new TerminalPtyError('invalid-env', `环境变量名非法：${key}`)
    }
    if (FORBIDDEN_ENV_KEYS.has(key.toUpperCase())) {
      throw new TerminalPtyError('invalid-env', `环境变量被禁止：${key}`)
    }
    if (value === undefined) {
      result[key] = undefined
      continue
    }
    if (typeof value !== 'string' && typeof value !== 'number' && typeof value !== 'boolean') {
      throw new TerminalPtyError('invalid-env', `环境变量值类型非法：${key}`)
    }
    // 归一化后的文本值
    const text = String(value)
    if (text.includes('\0')) {
      throw new TerminalPtyError('invalid-env', `环境变量值包含空字符：${key}`)
    }
    result[key] = text
  }
  return result
}
// 合并父进程环境
export function mergePtyEnvironment(
  explicit: Record<string, string | undefined>,
  inheritEnv: boolean | undefined,
): Record<string, string | undefined> {
  if (inheritEnv === false) {
    return { ...explicit }
  }
  return { ...process.env, ...explicit }
}
// 归一化终端尺寸
export function normalizePtyDimension(
  raw: number | undefined,
  fallback: number,
  min: number,
  max: number,
  label: string,
): number {
  const value = raw === undefined ? fallback : raw
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new TerminalPtyError('invalid-size', `${label} 必须是 ${min}~${max} 的整数`)
  }
  return value
}
// 追加输出并保留尾部上限
export function appendBoundedText(current: string, chunk: string, maxChars: number): string {
  // 合并后的文本
  const merged = current + chunk
  return merged.length <= maxChars ? merged : merged.slice(merged.length - maxChars)
}
// 断言正整数配置
export function assertPositivePtyLimit(value: number, label: string): void {
  if (!Number.isInteger(value) || value <= 0) {
    throw new TerminalPtyError('invalid-size', `${label} 必须是正整数`)
  }
}
// 判断终端尺寸是否合法
export function isValidPtyDimension(value: number, min: number, max: number): boolean {
  return Number.isInteger(value) && value >= min && value <= max
}
// 提取可读错误文本
export function toErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}
/** 退出等待门：把后端退出事件转换为可等待结果 */
export class TerminalPtyExitGate {
  /** 是否已退出 */
  private settled = false
  /** 等待器集合 */
  private readonly waiters = new Set<(exited: boolean) => void>()
  /** 标记已退出并唤醒等待器 */
  markExited(): void {
    this.settled = true
    for (const waiter of [...this.waiters]) {
      waiter(true)
    }
    this.waiters.clear()
  }
  /** 取消全部等待器 */
  cancel(): void {
    for (const waiter of [...this.waiters]) {
      waiter(false)
    }
    this.waiters.clear()
  }
  /** 等待退出或超时 */
  wait(timeoutMs: number): Promise<boolean> {
    if (this.settled) {
      return Promise.resolve(true)
    }
    return new Promise<boolean>((resolve) => {
      // 是否已结算
      let finished = false
      // 结算等待
      const finish = (exited: boolean): void => {
        if (finished) {
          return
        }
        finished = true
        clearTimeout(timer)
        this.waiters.delete(waiter)
        resolve(exited)
      }
      // 退出一旦发生即结算
      const waiter = (): void => finish(true)
      // 超时定时器
      const timer = setTimeout(() => finish(false), timeoutMs)
      timer.unref?.()
      this.waiters.add(waiter)
    })
  }
}
// 构建会话快照
export function buildPtySnapshot(input: PtySnapshotInput): TerminalPtySnapshot {
  return {
    sessionId: input.sessionId,
    providerId: input.command.providerId,
    pid: input.pid,
    shell: input.command.executable,
    args: [...input.command.args],
    cwd: input.command.cwd,
    cols: input.cols,
    rows: input.rows,
    status: input.status,
    output: input.output,
    startedAt: input.startedAt,
    endedAt: input.endedAt,
    lastActivityAt: input.lastActivityAt,
    exitCode: input.exitInfo?.exitCode,
    signal: input.exitInfo?.signal,
  }
}
// 请求终止后端进程
export function killPtyProcess(process: TerminalPtyProcess | null): void {
  if (process === null) {
    return
  }
  try {
    process.kill()
  } catch {
    // 进程已退出时忽略终止异常
  }
}
