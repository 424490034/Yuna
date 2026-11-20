// info 终端启动服务：校验请求、解析提供方、经安全启动代理拉起进程并跟踪状态与停止

import { randomUUID } from 'node:crypto'

import type { LaunchProcess, LaunchProviderPolicy } from './launchBrokerCore'
import { LaunchBroker } from './launchBrokerCore'
import { resolveTerminalLaunchCommand } from './terminalLaunchCore'
import {
  createLaunchFailure,
  mapLaunchError,
  mapResolutionFailure,
  parseTerminalLaunchRequest,
} from './terminalLaunchServiceSupport'
import {
  DEFAULT_TERMINAL_LAUNCH_TIMEOUT_MS,
  type TerminalLaunchServiceOptions,
  type TerminalLaunchSnapshot,
  type TerminalLaunchStartResult,
  type TerminalLaunchStopResult,
} from './terminalLaunchServiceTypes'

export {
  DEFAULT_TERMINAL_LAUNCH_TIMEOUT_MS,
  type TerminalLaunchFailure,
  type TerminalLaunchRequestInput,
  type TerminalLaunchServiceErrorCode,
  type TerminalLaunchServiceOptions,
  type TerminalLaunchSnapshot,
  type TerminalLaunchStartResult,
  type TerminalLaunchStopResult,
} from './terminalLaunchServiceTypes'

/** 服务内部启动记录 */
interface TerminalLaunchRecord {
  /** 启动标识 */
  id: string
  /** 提供方 id */
  providerId: string
  /** 已启动进程 */
  process: LaunchProcess
}

/** 终端启动服务实现 */
export class TerminalLaunchService {
  /** 服务选项 */
  private readonly options: TerminalLaunchServiceOptions
  /** 启动记录集合 */
  private readonly launches = new Map<string, TerminalLaunchRecord>()
  /** 是否已关闭 */
  private closed = false

  constructor(options: TerminalLaunchServiceOptions = {}) {
    this.options = options
  }

  /** 启动终端进程并返回状态快照 */
  start(input: unknown): TerminalLaunchStartResult {
    if (this.closed) {
      return createLaunchFailure('closed', '终端启动服务已关闭')
    }
    // 请求解析结果
    const parsed = parseTerminalLaunchRequest(input)
    if (!parsed.valid) {
      return parsed.failure
    }
    // 生效的提供方 id（请求优先于服务缺省）
    const providerId = parsed.request.providerId ?? this.options.providerId
    // 生效的工作目录
    const cwd = parsed.request.cwd ?? this.options.cwd ?? process.cwd()
    // 命令解析结果
    const resolution = resolveTerminalLaunchCommand({
      providerId,
      cwd,
      platform: this.options.platform,
      env: this.options.env,
      searchDirs: this.options.searchDirs,
      specs: this.options.specs,
      executableOverrides: this.options.executableOverrides,
    })
    if (!resolution.available) {
      return mapResolutionFailure(resolution.reason, resolution.detail)
    }
    // 本次启动标识
    const launchId =
      parsed.request.launchId === undefined
        ? `terminal-${randomUUID()}`
        : parsed.request.launchId
    if (this.launches.has(launchId)) {
      return createLaunchFailure('duplicate-launch', `启动标识已存在：${launchId}`, { launchId })
    }
    // 本次提供方白名单策略
    const provider: LaunchProviderPolicy = {
      id: resolution.command.providerId,
      kind: 'terminal',
      executable: resolution.command.executable,
    }
    // 安全启动代理
    const broker = new LaunchBroker({
      providers: [provider],
      defaultCwd: resolution.command.cwd,
      defaultTimeoutMs: this.options.defaultTimeoutMs ?? DEFAULT_TERMINAL_LAUNCH_TIMEOUT_MS,
      inheritEnv: this.options.inheritEnv,
      maxOutputChars: this.options.maxOutputChars,
      stopGraceMs: this.options.stopGraceMs,
      security: this.options.security,
    })
    try {
      // 已启动的进程
      const launched = broker.start(
        {
          providerId: resolution.command.providerId,
          command: resolution.command.executable,
          args: resolution.command.args,
          cwd: resolution.command.cwd,
          env: parsed.request.env,
          timeoutMs: parsed.request.timeoutMs,
        },
        launchId,
      )
      // 启动记录
      const record: TerminalLaunchRecord = {
        id: launchId,
        providerId: resolution.command.providerId,
        process: launched,
      }
      this.launches.set(launchId, record)
      return { ok: true, launch: this.snapshot(record) }
    } catch (error) {
      return mapLaunchError(error, launchId)
    }
  }

  /** 查询单个启动状态 */
  status(id: string): TerminalLaunchSnapshot | null {
    // 命中的启动记录
    const record = this.launches.get(id)
    return record === undefined ? null : this.snapshot(record)
  }

  /** 列出全部启动状态 */
  list(): TerminalLaunchSnapshot[] {
    return [...this.launches.values()].map((record) => this.snapshot(record))
  }

  /** 等待指定启动结算 */
  async wait(id: string): Promise<TerminalLaunchSnapshot | null> {
    // 命中的启动记录
    const record = this.launches.get(id)
    if (record === undefined) {
      return null
    }
    await record.process.wait()
    return this.snapshot(record)
  }

  /** 停止指定启动 */
  async stop(id: string): Promise<TerminalLaunchStopResult> {
    // 命中的启动记录
    const record = this.launches.get(id)
    if (record === undefined) {
      return createLaunchFailure('unknown-launch', `未知的启动标识：${id}`, { launchId: id })
    }
    await record.process.stop()
    return { ok: true, launch: this.snapshot(record) }
  }

  /** 停止全部启动并清空跟踪记录 */
  async cleanup(): Promise<void> {
    this.closed = true
    // 待结算的停止流程
    const pending = [...this.launches.values()].map((record) => record.process.stop())
    await Promise.all(pending)
    this.launches.clear()
  }

  /** 构造状态快照 */
  private snapshot(record: TerminalLaunchRecord): TerminalLaunchSnapshot {
    // 启动记录对应的进程
    const processHandle = record.process
    // 已结算的退出结果
    const result = processHandle.result
    return {
      id: record.id,
      providerId: record.providerId,
      pid: processHandle.pid,
      status: processHandle.status,
      running: processHandle.running,
      cwd: processHandle.request.cwd,
      command: processHandle.request.command,
      args: [...processHandle.request.args],
      stdout: processHandle.stdout,
      stderr: processHandle.stderr,
      startedAt: processHandle.startedAt,
      durationMs: result?.durationMs ?? Date.now() - processHandle.startedAt,
      result: result === undefined ? undefined : { ...result },
    }
  }
}

/** 创建终端启动服务 */
export function createTerminalLaunchService(
  options: TerminalLaunchServiceOptions = {},
): TerminalLaunchService {
  return new TerminalLaunchService(options)
}
