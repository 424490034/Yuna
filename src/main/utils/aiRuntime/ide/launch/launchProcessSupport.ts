// info 启动进程辅助：有界输出缓冲、归一化请求断言、环境解析与选项校验

import { type ChildProcess } from 'node:child_process'
import path from 'node:path'

import { terminateProcessTree } from '../../../subprocess/subprocessSecurityCore'
import { LaunchBrokerError } from './launchBrokerTypes'
import { type NormalizedLaunchRequest } from './launchTypes'

/** 有界尾部文本缓冲 */
export class BoundedTail {
  /** 保留字符上限 */
  private readonly maxChars: number
  /** 当前文本 */
  private text = ''

  constructor(maxChars: number) {
    this.maxChars = maxChars
  }

  /** 追加文本并截断到上限 */
  push(chunk: string): void {
    this.text += chunk
    if (this.text.length > this.maxChars) {
      this.text = this.text.slice(-this.maxChars)
    }
  }

  /** 当前文本快照 */
  get value(): string {
    return this.text
  }
}

/** 抛出归一化请求错误 */
function fail(message: string): never {
  throw new LaunchBrokerError('invalid-normalized-request', message)
}

/** 断言进程 id 合法 */
export function assertLaunchProcessId(id: string): void {
  if (typeof id !== 'string' || id.trim().length === 0) {
    throw new LaunchBrokerError('invalid-process-id', '进程 id 必须是非空字符串')
  }
}

/** 断言请求已完成归一化校验 */
export function assertNormalizedLaunchRequest(request: NormalizedLaunchRequest): void {
  if (typeof request !== 'object' || request === null) {
    fail('启动请求必须是归一化对象')
  }
  if (request.kind !== 'terminal' && request.kind !== 'app') {
    fail('启动请求的提供方类型非法')
  }
  if (typeof request.providerId !== 'string' || request.providerId.length === 0) {
    fail('启动请求缺少提供方 id')
  }
  if (
    typeof request.command !== 'string' ||
    request.command.length === 0 ||
    request.command.includes('\0')
  ) {
    fail('启动请求的命令非法')
  }
  if (!Array.isArray(request.args)) {
    fail('启动请求的参数必须是数组')
  }
  for (const arg of request.args) {
    if (typeof arg !== 'string' || arg.includes('\0')) {
      fail('启动请求的参数必须是合法字符串')
    }
  }
  if (typeof request.cwd !== 'string' || !path.isAbsolute(request.cwd)) {
    fail('启动请求的工作目录必须是绝对路径')
  }
  if (typeof request.env !== 'object' || request.env === null || Array.isArray(request.env)) {
    fail('启动请求的环境变量必须是对象')
  }
  for (const value of Object.values(request.env)) {
    if (typeof value !== 'string') {
      fail('启动请求的环境变量值必须是字符串')
    }
  }
  if (!Number.isInteger(request.timeoutMs) || request.timeoutMs <= 0) {
    fail('启动请求的超时必须是正整数')
  }
}

/** 解析子进程环境变量（默认继承父进程后由归一化值覆盖） */
export function resolveEnv(
  request: NormalizedLaunchRequest,
  inheritEnv: boolean | undefined,
): NodeJS.ProcessEnv {
  if (inheritEnv === false) {
    return { ...request.env }
  }
  return { ...process.env, ...request.env }
}

/** 校验正整数选项 */
export function assertPositiveInteger(value: number, label: string): void {
  if (!Number.isInteger(value) || value <= 0) {
    fail(`${label}必须是正整数`)
  }
}

/** 终止启动进程（启用树终止时清理整棵进程树） */
export function killLaunchProcess(
  child: ChildProcess,
  signal: NodeJS.Signals,
  terminateTree: boolean,
): Promise<void> {
  if (!terminateTree) {
    child.kill(signal)
    return Promise.resolve()
  }
  return terminateProcessTree({
    pid: child.pid,
    signal,
    detachedGroup: process.platform !== 'win32',
    fallback: (value) => {
      child.kill(value)
    },
  })
}

/** 进程初始化参数 */
export interface LaunchProcessInit {
  /** 进程标识 */
  id: string
  /** 归一化启动请求 */
  request: NormalizedLaunchRequest
  /** 已创建的子进程 */
  child: ChildProcess
  /** 输出保留字符上限 */
  maxOutputChars: number
  /** 停止优雅等待毫秒 */
  stopGraceMs: number
  /** 是否启用进程树终止 */
  terminateTree: boolean
  /** 输出块回调（可选；缺省不通知） */
  onOutput?: (channel: 'stdout' | 'stderr', chunk: string) => void
}

/** 退出结算输入 */
export interface LaunchSettleInput {
  /** 退出码 */
  code: number | null
  /** 终止信号 */
  signal: NodeJS.Signals | null
  /** 启动失败原因 */
  error?: string
}
