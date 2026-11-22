// info JSONL worker 安全控制：启动校验、环境构建、认证门、消息处理与进程终止

import { type ChildProcessWithoutNullStreams } from 'node:child_process'

import { WorkerAuthGate } from './subprocessWorkerAuthGate'
import { terminateProcessTree } from './subprocessSecurityCore'
import { SubprocessSecurityGuard } from './subprocessSecurityGuardCore'
import {
  SubprocessSecurityError,
  type SubprocessSecurityOptions,
} from './subprocessSecurityTypes'
import {
  WorkerClientError,
  type ControlMessage,
  type WorkerClientErrorCode,
} from './subprocessWorkerTypes'

/** 启动阶段输入 */
export interface WorkerSecuritySpawnInput {
  /** 可执行命令 */
  command: string
  /** 参数列表 */
  args?: readonly string[]
  /** 工作目录 */
  cwd?: string
  /** 子进程环境 */
  env?: Record<string, string | undefined>
}

/** 启动阶段产出 */
export interface WorkerSecuritySpawnOutput {
  /** 已过滤的子进程环境 */
  env: Record<string, string | undefined> | undefined
  /** 是否创建独立进程组 */
  detached: boolean
}

/** 入站响应消息 */
export interface WorkerSecurityResponseMessage {
  /** 请求 id */
  id?: unknown
  /** 成功结果 */
  result?: unknown
  /** 远程错误 */
  error?: unknown
}

/** 入站行处理结果 */
export interface WorkerSecurityLineResult {
  /** 处理动作 */
  action: 'consumed' | 'request' | 'failure'
  /** 可交给请求路由的响应消息 */
  message?: WorkerSecurityResponseMessage
  /** 安全失败错误 */
  error?: WorkerClientError
}

/** 终止流程输入 */
export interface WorkerTerminationInput {
  /** 子进程实例 */
  child: ChildProcessWithoutNullStreams
  /** 发送优雅关闭消息 */
  sendShutdown: () => void
  /** 等待进程退出（超时返回 false） */
  waitForExit: (timeoutMs: number) => Promise<boolean>
}

/** 安全控制配置 */
export interface WorkerSecurityControllerOptions {
  /** 安全选项 */
  security?: SubprocessSecurityOptions
  /** stderr 尾部快照读取器 */
  stderrTail: () => string
}

/** JSONL worker 安全控制器 */
export class WorkerSecurityController {
  /** 安全守卫 */
  private readonly guard: SubprocessSecurityGuard
  /** stderr 尾部读取器 */
  private readonly stderrTail: () => string
  /** 认证门 */
  private auth: WorkerAuthGate | undefined
  /** 是否启用进程树终止 */
  private treeKill = false
  /** 是否创建独立进程组 */
  private detachedGroup = false

  constructor(options: WorkerSecurityControllerOptions) {
    this.guard = new SubprocessSecurityGuard(options.security)
    this.stderrTail = options.stderrTail
  }

  /** 启动前校验并产出环境与进程组配置 */
  prepareSpawn(input: WorkerSecuritySpawnInput): WorkerSecuritySpawnOutput {
    this.guard.assertSpawnInput({
      command: input.command,
      args: input.args,
      cwd: input.cwd,
    })
    this.treeKill = this.guard.terminateTree
    this.detachedGroup = this.treeKill && process.platform !== 'win32'
    return {
      env: this.guard.buildEnvironment(input.env),
      detached: this.detachedGroup,
    }
  }

  /** 启动认证握手 */
  startAuth(send: (message: ControlMessage) => void): void {
    this.auth = new WorkerAuthGate({
      required: this.guard.requiresAuth,
      timeoutMs: this.guard.handshakeTimeoutMs,
      send: () => send({ type: 'auth', token: this.guard.authToken }),
      createError: (code, message) =>
        new WorkerClientError(code, message, { stderrTail: this.stderrTail() }),
    })
  }

  /** 等待认证握手完成 */
  waitAuth(): Promise<void> {
    return this.auth?.wait() ?? Promise.resolve()
  }

  /** 编码出站请求 */
  encodeRequest(id: string, method: string, params?: unknown): string {
    try {
      this.guard.assertOutgoingRequest(id, method)
      return this.guard.encodeOutgoing({ id, method, params })
    } catch (error) {
      throw this.toClientError(error)
    }
  }

  /** 编码控制消息 */
  encodeControl(message: ControlMessage): string {
    try {
      return this.guard.encodeOutgoing(message)
    } catch (error) {
      throw this.toClientError(error)
    }
  }

  /** 处理入站响应行 */
  handleLine(line: string): WorkerSecurityLineResult {
    try {
      this.guard.assertIncomingLine(line)
    } catch (error) {
      return { action: 'failure', error: this.toClientError(error) }
    }
    if (line.trim().length === 0) {
      return { action: 'consumed' }
    }
    let parsed: unknown
    try {
      parsed = JSON.parse(line)
    } catch {
      return { action: 'consumed' }
    }
    if (typeof parsed !== 'object' || parsed === null) {
      return { action: 'consumed' }
    }
    const message = parsed as Record<string, unknown>
    if (message.type === 'auth-ok') {
      this.auth?.markReady()
      return { action: 'consumed' }
    }
    if (message.type === 'auth-failed') {
      const error = new WorkerClientError('auth', 'worker 拒绝认证令牌', {
        stderrTail: this.stderrTail(),
        securityCode: 'auth-invalid',
      })
      this.auth?.fail(error)
      return { action: 'failure', error }
    }
    if (message.type !== undefined) {
      return { action: 'consumed' }
    }
    if (typeof message.id !== 'string') {
      return { action: 'consumed' }
    }
    try {
      this.guard.assertRequestId(message.id)
    } catch (error) {
      return { action: 'failure', error: this.toClientError(error) }
    }
    return { action: 'request', message }
  }

  /** 标记认证失败并拒绝等待握手的请求 */
  fail(code: WorkerClientErrorCode, message: string): void {
    this.auth?.fail(new WorkerClientError(code, message, { stderrTail: this.stderrTail() }))
  }

  /** 清理认证定时器 */
  dispose(): void {
    this.auth?.dispose()
  }

  /** 安全终止子进程（启用树终止时清理整棵进程树） */
  async terminate(input: WorkerTerminationInput): Promise<void> {
    const { child, sendShutdown, waitForExit } = input
    if (child.exitCode !== null || child.signalCode !== null) {
      return
    }
    const fallback = (signal: NodeJS.Signals): void => {
      child.kill(signal)
    }
    if (this.treeKill) {
      await terminateProcessTree({
        pid: child.pid,
        signal: 'SIGTERM',
        detachedGroup: this.detachedGroup,
        fallback,
      })
      if (!(await waitForExit(500))) {
        await terminateProcessTree({
          pid: child.pid,
          signal: 'SIGKILL',
          detachedGroup: this.detachedGroup,
          fallback,
        })
        await waitForExit(500)
      }
      return
    }
    sendShutdown()
    if (await waitForExit(500)) {
      return
    }
    child.kill('SIGTERM')
    if (await waitForExit(500)) {
      return
    }
    child.kill('SIGKILL')
    await waitForExit(500)
  }

  /** 将安全错误转换为客户端错误 */
  private toClientError(error: unknown): WorkerClientError {
    const securityCode =
      error instanceof SubprocessSecurityError ? error.code : undefined
    const message = error instanceof Error ? error.message : '子进程安全校验失败'
    return new WorkerClientError('security', message, {
      stderrTail: this.stderrTail(),
      securityCode,
    })
  }
}
