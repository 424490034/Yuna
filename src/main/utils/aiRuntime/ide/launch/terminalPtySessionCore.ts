// info PTY 会话实现：生命周期、输入、尺寸、有界输出、退出等待与资源清理
import { SubprocessSecurityGuard } from '../../../subprocess/subprocessSecurityGuardCore'
import { nodePtyBackend } from './terminalPtyBackend'
import {
  DEFAULT_TERMINAL_PTY_COLS, DEFAULT_TERMINAL_PTY_OUTPUT_CHARS, DEFAULT_TERMINAL_PTY_ROWS,
  DEFAULT_TERMINAL_PTY_STOP_TIMEOUT_MS, MAX_TERMINAL_PTY_DIMENSION, MIN_TERMINAL_PTY_COLS,
  MIN_TERMINAL_PTY_ROWS, TerminalPtyError, type TerminalPtyBackend, type TerminalPtyCommand,
  type TerminalPtyDisposable, type TerminalPtyExitInfo, type TerminalPtyProcess,
  type TerminalPtySessionOptions, type TerminalPtySnapshot, type TerminalPtyStatus,
} from './terminalPtyTypes'
import {
  TerminalPtyExitGate, appendBoundedText, assertPositivePtyLimit, buildPtySnapshot,
  isValidPtyDimension, killPtyProcess, mergePtyEnvironment, normalizePtyCommand,
  normalizePtyDimension, normalizePtyEnvironment, normalizePtySessionId, toErrorMessage,
} from './terminalPtySupport'
import { TerminalQueryResponder } from './terminalQueryResponder'
/** PTY 会话实现 */
export class TerminalPtySession {
  /** 会话 id */
  readonly sessionId: string
  /** 原始启动命令 */
  private readonly command: TerminalPtyCommand
  /** 启动选项 */
  private readonly options: TerminalPtySessionOptions
  /** 生效后端 */
  private readonly backend: TerminalPtyBackend
  /** 可控时钟 */
  private readonly now: () => number
  /** 输出上限 */
  private readonly maxOutputChars: number
  /** 停止等待毫秒 */
  private readonly stopTimeoutMs: number
  /** 归一化命令 */
  private normalized: TerminalPtyCommand | null = null
  /** 后端进程句柄 */
  private ptyProcess: TerminalPtyProcess | null = null
  /** 数据监听句柄 */
  private dataDisposable: TerminalPtyDisposable | null = null
  /** 退出监听句柄 */
  private exitDisposable: TerminalPtyDisposable | null = null
  /** 数据订阅集合 */
  private readonly dataListeners = new Set<(data: string) => void>()
  /** 退出订阅集合 */
  private readonly exitListeners = new Set<(info: TerminalPtyExitInfo) => void>()
  /** 退出等待门 */
  private readonly exitGate = new TerminalPtyExitGate()
  /** 终端查询应答器 */
  private readonly queryResponder = new TerminalQueryResponder()
  /** 当前状态 */
  private statusValue: TerminalPtyStatus = 'idle'
  /** 进程号 */
  private pidValue = 0
  /** 列数 */
  private colsValue = DEFAULT_TERMINAL_PTY_COLS
  /** 行数 */
  private rowsValue = DEFAULT_TERMINAL_PTY_ROWS
  /** 有界输出 */
  private outputValue = ''
  /** 启动时间 */
  private startedAtValue = 0
  /** 结束时间 */
  private endedAtValue: number | undefined
  /** 最近活动时间 */
  private lastActivityAtValue = 0
  /** 退出事件 */
  private exitInfoValue: TerminalPtyExitInfo | undefined
  constructor(options: TerminalPtySessionOptions) {
    this.options = options
    this.sessionId = normalizePtySessionId(options.sessionId)
    this.command = options.command
    this.backend = options.backend ?? nodePtyBackend
    this.now = options.now ?? Date.now
    this.maxOutputChars = options.maxOutputChars ?? DEFAULT_TERMINAL_PTY_OUTPUT_CHARS
    this.stopTimeoutMs = options.stopTimeoutMs ?? DEFAULT_TERMINAL_PTY_STOP_TIMEOUT_MS
    assertPositivePtyLimit(this.maxOutputChars, '输出上限')
    assertPositivePtyLimit(this.stopTimeoutMs, '停止等待')
  }
  /** 启动会话并返回快照 */
  start(): TerminalPtySnapshot {
    if (this.ptyProcess !== null || this.statusValue !== 'idle') {
      throw new TerminalPtyError('already-started', `会话已启动：${this.sessionId}`)
    }
    // 归一化命令
    const command = normalizePtyCommand(this.command)
    // 合并后的环境变量
    const environment = mergePtyEnvironment(
      normalizePtyEnvironment(this.options.env),
      this.options.inheritEnv,
    )
    // 安全守卫
    const security = new SubprocessSecurityGuard(this.options.security)
    security.assertSpawnInput({ command: command.executable, args: command.args, cwd: command.cwd })
    // 归一化尺寸
    this.colsValue = normalizePtyDimension(
      this.options.cols, DEFAULT_TERMINAL_PTY_COLS, MIN_TERMINAL_PTY_COLS,
      MAX_TERMINAL_PTY_DIMENSION, '列数',
    )
    this.rowsValue = normalizePtyDimension(
      this.options.rows, DEFAULT_TERMINAL_PTY_ROWS, MIN_TERMINAL_PTY_ROWS,
      MAX_TERMINAL_PTY_DIMENSION, '行数',
    )
    try {
      this.ptyProcess = this.backend.spawn({
        executable: command.executable,
        args: command.args,
        cwd: command.cwd,
        env: security.buildEnvironment(environment) ?? {},
        cols: this.colsValue,
        rows: this.rowsValue,
      })
    } catch (error) {
      throw new TerminalPtyError('spawn-failed', toErrorMessage(error))
    }
    this.normalized = command
    this.pidValue = this.ptyProcess.pid
    this.statusValue = 'running'
    this.startedAtValue = this.now()
    this.lastActivityAtValue = this.startedAtValue
    this.dataDisposable = this.ptyProcess.onData((data) => this.handleData(data))
    this.exitDisposable = this.ptyProcess.onExit((info) => this.handleExit(info))
    return this.status()
  }
  /** 写入终端输入 */
  write(data: string): boolean {
    if (this.statusValue !== 'running' || this.ptyProcess === null || typeof data !== 'string') {
      return false
    }
    try {
      this.ptyProcess.write(data)
      this.lastActivityAtValue = this.now()
      return true
    } catch {
      return false
    }
  }
  /** 调整终端尺寸 */
  resize(cols: number, rows: number): boolean {
    if (this.statusValue !== 'running' || this.ptyProcess === null) {
      return false
    }
    if (
      !isValidPtyDimension(cols, MIN_TERMINAL_PTY_COLS, MAX_TERMINAL_PTY_DIMENSION) ||
      !isValidPtyDimension(rows, MIN_TERMINAL_PTY_ROWS, MAX_TERMINAL_PTY_DIMENSION)
    ) {
      return false
    }
    try {
      this.ptyProcess.resize(cols, rows)
      this.colsValue = cols
      this.rowsValue = rows
      this.lastActivityAtValue = this.now()
      return true
    } catch {
      return false
    }
  }
  /** 订阅输出事件 */
  onData(listener: (data: string) => void): () => void {
    this.dataListeners.add(listener)
    return () => this.dataListeners.delete(listener)
  }
  /** 订阅退出事件 */
  onExit(listener: (info: TerminalPtyExitInfo) => void): () => void {
    this.exitListeners.add(listener)
    if (this.statusValue === 'exited' && this.exitInfoValue !== undefined) {
      listener(this.exitInfoValue)
    }
    return () => this.exitListeners.delete(listener)
  }
  /** 返回当前快照 */
  status(): TerminalPtySnapshot {
    return buildPtySnapshot({
      command: this.normalized ?? this.command,
      sessionId: this.sessionId,
      pid: this.pidValue,
      cols: this.colsValue,
      rows: this.rowsValue,
      status: this.statusValue,
      output: this.outputValue,
      startedAt: this.startedAtValue,
      endedAt: this.endedAtValue,
      lastActivityAt: this.lastActivityAtValue,
      exitInfo: this.exitInfoValue,
    })
  }
  /** 停止会话并等待退出 */
  async stop(): Promise<TerminalPtySnapshot> {
    if (this.statusValue !== 'running' || this.ptyProcess === null) {
      return this.status()
    }
    killPtyProcess(this.ptyProcess)
    // 是否在等待期内退出
    const exited = await this.exitGate.wait(this.stopTimeoutMs)
    if (!exited && this.statusValue === 'running') {
      killPtyProcess(this.ptyProcess)
      await this.exitGate.wait(this.stopTimeoutMs)
    }
    return this.status()
  }
  /** 释放监听并终止运行中的进程 */
  cleanup(): void {
    if (this.statusValue === 'running' && this.ptyProcess !== null) {
      killPtyProcess(this.ptyProcess)
    }
    this.disposeBackendListeners()
    this.dataListeners.clear()
    this.exitListeners.clear()
    this.exitGate.cancel()
  }
  /** 处理后端输出 */
  private handleData(data: string): void {
    if (this.statusValue !== 'running') {
      return
    }
    this.outputValue = appendBoundedText(this.outputValue, data, this.maxOutputChars)
    this.lastActivityAtValue = this.now()
    this.respondToQueries(data)
    for (const listener of [...this.dataListeners]) {
      listener(data)
    }
  }
  /** 应答输出中的终端能力查询并写回 PTY 输入 */
  private respondToQueries(data: string): void {
    if (this.ptyProcess === null) {
      return
    }
    // 本块应回写的终端应答
    const replies = this.queryResponder.feed(data)
    if (replies.length === 0) {
      return
    }
    try {
      this.ptyProcess.write(replies)
      this.lastActivityAtValue = this.now()
    } catch {
      // 进程已退出时忽略回写失败
    }
  }
  /** 处理后端退出 */
  private handleExit(info: TerminalPtyExitInfo): void {
    if (this.statusValue === 'exited') {
      return
    }
    this.statusValue = 'exited'
    this.exitInfoValue = { ...info }
    this.endedAtValue = this.now()
    this.lastActivityAtValue = this.endedAtValue
    this.disposeBackendListeners()
    this.exitGate.markExited()
    for (const listener of [...this.exitListeners]) {
      listener({ ...info })
    }
  }
  /** 释放后端监听 */
  private disposeBackendListeners(): void {
    this.dataDisposable?.dispose()
    this.exitDisposable?.dispose()
    this.dataDisposable = null
    this.exitDisposable = null
  }
}
/** 创建 PTY 会话 */
export function createTerminalPtySession(options: TerminalPtySessionOptions): TerminalPtySession {
  return new TerminalPtySession(options)
}
