// info PTY 服务基类：会话状态、事件监听、历史维护与空闲扫描定时器

import type { TerminalPtySession } from './terminalPtyCore'
import type { TerminalPtyExitInfo } from './terminalPtyCore'
import {
  DEFAULT_TERMINAL_PTY_HISTORY_LIMIT,
  DEFAULT_TERMINAL_PTY_IDLE_SWEEP_MS,
  DEFAULT_TERMINAL_PTY_MAX_SESSIONS,
  type TerminalPtyServiceDataEvent,
  type TerminalPtyServiceExitEvent,
  type TerminalPtyServiceOptions,
  type TerminalPtySessionSnapshot,
} from './terminalPtyServiceTypes'
import { toPtyServiceSnapshot } from './terminalPtyServiceSupport'

/** 活跃会话记录 */
export interface TerminalPtyRecord {
  /** 会话实例 */
  session: TerminalPtySession
  /** 归属标识 */
  ownerId: string | null
  /** 取消输出订阅 */
  unsubscribeData: () => void
  /** 取消退出订阅 */
  unsubscribeExit: () => void
}

/** PTY 服务共享状态 */
export abstract class TerminalPtyServiceBase {
  /** 服务选项 */
  protected readonly options: TerminalPtyServiceOptions
  /** 最大并发会话数 */
  protected readonly maxSessions: number
  /** 历史保留条数 */
  protected readonly historyLimit: number
  /** 空闲超时毫秒 */
  protected readonly idleTimeoutMs: number
  /** 空闲扫描间隔毫秒 */
  protected readonly idleSweepIntervalMs: number
  /** 可控时钟 */
  protected readonly now: () => number
  /** 活跃会话 */
  protected readonly sessions = new Map<string, TerminalPtyRecord>()
  /** 已退出历史 */
  protected readonly historyRecords: TerminalPtySessionSnapshot[] = []
  /** 是否已关闭 */
  protected closed = false
  /** 输出监听集合 */
  private readonly dataListeners = new Set<(event: TerminalPtyServiceDataEvent) => void>()
  /** 退出监听集合 */
  private readonly exitListeners = new Set<(event: TerminalPtyServiceExitEvent) => void>()
  /** 空闲扫描定时器 */
  private idleTimer: NodeJS.Timeout | null = null
  /** 是否正在扫描 */
  private sweeping = false

  constructor(options: TerminalPtyServiceOptions) {
    this.options = options
    this.maxSessions = limitOf(options.maxSessions, DEFAULT_TERMINAL_PTY_MAX_SESSIONS, 1)
    this.historyLimit = limitOf(options.historyLimit, DEFAULT_TERMINAL_PTY_HISTORY_LIMIT, 0)
    this.idleTimeoutMs = limitOf(options.idleTimeoutMs, 0, 0)
    this.idleSweepIntervalMs = limitOf(
      options.idleSweepIntervalMs,
      Math.min(DEFAULT_TERMINAL_PTY_IDLE_SWEEP_MS, Math.max(50, Math.floor(this.idleTimeoutMs / 2))),
      1,
    )
    this.now = options.now ?? Date.now
  }

  /** 订阅会话输出 */
  onData(listener: (event: TerminalPtyServiceDataEvent) => void): () => void {
    this.dataListeners.add(listener)
    return () => this.dataListeners.delete(listener)
  }

  /** 订阅会话退出 */
  onExit(listener: (event: TerminalPtyServiceExitEvent) => void): () => void {
    this.exitListeners.add(listener)
    return () => this.exitListeners.delete(listener)
  }

  /** 回收空闲超时会话 */
  abstract sweepIdle(now?: number): Promise<number>

  /** 绑定会话事件 */
  protected attachSession(record: TerminalPtyRecord): void {
    record.unsubscribeData = record.session.onData((data) => {
      for (const listener of [...this.dataListeners]) {
        listener({ sessionId: record.session.sessionId, data })
      }
    })
    record.unsubscribeExit = record.session.onExit((info) => this.handleExit(record, info))
  }

  /** 转换会话快照 */
  protected snapshotOf(record: TerminalPtyRecord): TerminalPtySessionSnapshot {
    return toPtyServiceSnapshot(record.session, record.ownerId)
  }

  /** 判断会话 id 是否已占用 */
  protected hasSessionId(sessionId: string): boolean {
    return this.sessions.has(sessionId) || this.historyRecords.some((item) => item.sessionId === sessionId)
  }

  /** 确保空闲扫描定时器已启动 */
  protected ensureIdleTimer(): void {
    if (this.idleTimer !== null || this.idleTimeoutMs <= 0 || this.closed) {
      return
    }
    this.idleTimer = setInterval(() => {
      void this.runIdleSweep()
    }, this.idleSweepIntervalMs)
    this.idleTimer.unref?.()
  }

  /** 清理空闲扫描定时器 */
  protected clearIdleTimer(): void {
    if (this.idleTimer !== null) {
      clearInterval(this.idleTimer)
      this.idleTimer = null
    }
  }

  /** 重置运行状态 */
  protected resetRuntime(): void {
    this.clearIdleTimer()
    this.sessions.clear()
    this.historyRecords.length = 0
    this.dataListeners.clear()
    this.exitListeners.clear()
  }

  /** 处理会话退出 */
  private handleExit(record: TerminalPtyRecord, info: TerminalPtyExitInfo): void {
    record.unsubscribeData()
    record.unsubscribeExit()
    // 会话 id
    const sessionId = record.session.sessionId
    this.sessions.delete(sessionId)
    this.pushHistory(this.snapshotOf(record))
    for (const listener of [...this.exitListeners]) {
      listener({ sessionId, ...info })
    }
  }

  /** 追加有界历史 */
  protected pushHistory(snapshot: TerminalPtySessionSnapshot): void {
    if (this.historyLimit <= 0) {
      return
    }
    this.historyRecords.unshift(snapshot)
    if (this.historyRecords.length > this.historyLimit) {
      this.historyRecords.length = this.historyLimit
    }
  }

  /** 执行一次空闲扫描 */
  private async runIdleSweep(): Promise<void> {
    if (this.sweeping || this.closed) {
      return
    }
    this.sweeping = true
    try {
      await this.sweepIdle()
    } finally {
      this.sweeping = false
    }
  }
}

/** 归一化数值上限 */
function limitOf(value: number | undefined, fallback: number, min: number): number {
  return value !== undefined && Number.isInteger(value) && value >= min ? value : fallback
}
