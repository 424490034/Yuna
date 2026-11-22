// info PTY 宿主服务：启动、查询、写入、尺寸、停止、历史与清理

import { randomUUID } from 'node:crypto'

import { resolveTerminalLaunchCommand } from './terminalLaunchCore'
import { createTerminalPtySession, type TerminalPtySession } from './terminalPtySessionCore'
import { TerminalPtyServiceBase, type TerminalPtyRecord } from './terminalPtyServiceBase'
import {
  createPtyServiceFailure,
  mapPtyResolutionFailure,
  mapPtyStartError,
  parseTerminalPtyStartRequest,
} from './terminalPtyServiceSupport'
import type {
  TerminalPtyServiceOptions,
  TerminalPtySessionSnapshot,
  TerminalPtyStartResult,
  TerminalPtyStopResult,
} from './terminalPtyServiceTypes'

export {
  DEFAULT_TERMINAL_PTY_HISTORY_LIMIT,
  DEFAULT_TERMINAL_PTY_IDLE_SWEEP_MS,
  DEFAULT_TERMINAL_PTY_MAX_SESSIONS,
} from './terminalPtyServiceTypes'
export type {
  TerminalPtyServiceDataEvent,
  TerminalPtyServiceErrorCode,
  TerminalPtyServiceExitEvent,
  TerminalPtyServiceFailure,
  TerminalPtyServiceOptions,
  TerminalPtySessionSnapshot,
  TerminalPtyStartInput,
  TerminalPtyStartResult,
  TerminalPtyStopResult,
} from './terminalPtyServiceTypes'

/** PTY 宿主服务实现 */
export class TerminalPtyService extends TerminalPtyServiceBase {
  constructor(options: TerminalPtyServiceOptions = {}) {
    super(options)
  }

  /** 启动 PTY 会话 */
  start(input: unknown): TerminalPtyStartResult {
    if (this.closed) {
      return createPtyServiceFailure('closed', 'PTY 服务已关闭')
    }
    // 解析后的启动请求
    const parsed = parseTerminalPtyStartRequest(input)
    if (!parsed.valid) {
      return parsed.failure
    }
    // 请求中的显式提供方优先于服务缺省值
    const providerId = parsed.request.providerId ?? this.options.providerId
    // 生效工作目录
    const cwd = parsed.request.cwd ?? this.options.cwd ?? process.cwd()
    // 提供方解析结果
    const resolution = resolveTerminalLaunchCommand({
      providerId,
      cwd,
      platform: this.options.platform,
      env: this.options.env,
      searchDirs: this.options.searchDirs,
      specs: this.options.specs,
      executableOverrides: this.options.executableOverrides,
    })
    // 会话 id
    const sessionId = parsed.request.sessionId ?? `terminal-pty-${randomUUID()}`
    if (!resolution.available) {
      return mapPtyResolutionFailure(resolution.reason, resolution.detail, sessionId)
    }
    if (this.hasSessionId(sessionId)) {
      return createPtyServiceFailure('duplicate-session', `会话 id 已存在：${sessionId}`, { sessionId })
    }
    if (this.sessions.size >= this.maxSessions) {
      return createPtyServiceFailure('max-sessions', `活跃会话已达上限：${this.maxSessions}`, { sessionId })
    }
    // 新建会话
    let session: TerminalPtySession
    try {
      session = createTerminalPtySession({
        sessionId,
        command: resolution.command,
        env: parsed.request.env,
        cols: parsed.request.cols,
        rows: parsed.request.rows,
        inheritEnv: this.options.inheritEnv,
        maxOutputChars: this.options.maxOutputChars,
        stopTimeoutMs: this.options.stopTimeoutMs,
        backend: this.options.backend,
        security: this.options.security,
        now: this.now,
      })
    } catch (error) {
      return mapPtyStartError(error, sessionId)
    }
    // 会话记录
    const record: TerminalPtyRecord = {
      session,
      ownerId:
        parsed.request.ownerId === undefined
          ? (this.options.ownerId ?? null)
          : parsed.request.ownerId,
      unsubscribeData: () => undefined,
      unsubscribeExit: () => undefined,
    }
    this.sessions.set(sessionId, record)
    this.attachSession(record)
    try {
      session.start()
    } catch (error) {
      this.sessions.delete(sessionId)
      record.unsubscribeData()
      record.unsubscribeExit()
      session.cleanup()
      return mapPtyStartError(error, sessionId)
    }
    this.ensureIdleTimer()
    return { ok: true, session: this.snapshotOf(record) }
  }

  /** 查询指定会话 */
  status(sessionId: string): TerminalPtySessionSnapshot | null {
    // 活跃记录
    const record = this.sessions.get(sessionId)
    if (record !== undefined) {
      return this.snapshotOf(record)
    }
    return this.historyRecords.find((item) => item.sessionId === sessionId) ?? null
  }

  /** 列出活跃会话 */
  list(): TerminalPtySessionSnapshot[] {
    return [...this.sessions.values()].map((record) => this.snapshotOf(record))
  }

  /** 列出有界历史 */
  history(): TerminalPtySessionSnapshot[] {
    return [...this.historyRecords]
  }

  /** 写入指定会话 */
  write(sessionId: string, data: string): boolean {
    // 活跃记录
    const record = this.sessions.get(sessionId)
    return record === undefined ? false : record.session.write(data)
  }

  /** 调整指定会话尺寸 */
  resize(sessionId: string, cols: number, rows: number): boolean {
    // 活跃记录
    const record = this.sessions.get(sessionId)
    return record === undefined ? false : record.session.resize(cols, rows)
  }

  /** 停止指定会话 */
  async stop(sessionId: string): Promise<TerminalPtyStopResult> {
    // 活跃记录
    const record = this.sessions.get(sessionId)
    if (record === undefined) {
      // 已退出的历史记录
      const historic = this.historyRecords.find((item) => item.sessionId === sessionId)
      return historic === undefined
        ? createPtyServiceFailure('unknown-session', `未知会话：${sessionId}`, { sessionId })
        : { ok: true, session: historic }
    }
    // 停止后的快照
    const snapshot = await record.session.stop()
    if (snapshot.status === 'running') {
      return createPtyServiceFailure('stop-timeout', `停止会话超时：${sessionId}`, { sessionId })
    }
    if (this.sessions.delete(sessionId)) {
      record.unsubscribeData()
      record.unsubscribeExit()
      this.pushHistory(this.snapshotOf(record))
    }
    return { ok: true, session: this.snapshotOf(record) }
  }

  /** 停止全部活跃会话 */
  async stopAll(): Promise<number> {
    // 待停止会话 id
    const ids = [...this.sessions.keys()]
    // 停止结果
    const results = await Promise.all(ids.map((id) => this.stop(id)))
    return results.filter((result) => result.ok).length
  }

  /** 回收空闲超时会话 */
  async sweepIdle(now = this.now()): Promise<number> {
    if (this.idleTimeoutMs <= 0) {
      return 0
    }
    // 空闲会话 id
    const ids = [...this.sessions.values()]
      .filter((record) => {
        // 当前快照
        const snapshot = record.session.status()
        return snapshot.status === 'running' && now - snapshot.lastActivityAt >= this.idleTimeoutMs
      })
      .map((record) => record.session.sessionId)
    // 停止结果
    const results = await Promise.all(ids.map((id) => this.stop(id)))
    return results.filter((result) => result.ok).length
  }

  /** 清理全部会话与监听 */
  async cleanup(): Promise<void> {
    this.closed = true
    for (const record of [...this.sessions.values()]) {
      await record.session.stop()
      record.unsubscribeData()
      record.unsubscribeExit()
      record.session.cleanup()
    }
    this.resetRuntime()
  }

}

/** 创建 PTY 宿主服务 */
export function createTerminalPtyService(
  options: TerminalPtyServiceOptions = {},
): TerminalPtyService {
  return new TerminalPtyService(options)
}
