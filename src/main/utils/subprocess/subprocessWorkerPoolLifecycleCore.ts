// info 子进程工作池生命周期：worker 健康探测、重启退避、计量快照与排队记录

import type { JsonlWorkerClient } from './subprocessWorkerCore'
import type { SubprocessWorkerLease } from './subprocessWorkerPoolTypes'
import type { JsonlWorkerOptions } from './subprocessWorkerTypes'

/** 可探测存活状态的 worker */
export interface WorkerLiveness {
  /** 是否仍在运行 */
  readonly running: boolean
}

/** 判断 worker 是否健康可复用 */
export function isWorkerHealthy(worker: WorkerLiveness): boolean {
  return worker.running
}

/** 池内 worker 记录 */
export interface PoolWorkerRecord {
  /** worker 标识 */
  id: string
  /** 真实 JSONL 客户端 */
  client: JsonlWorkerClient
  /** 是否被租约占用 */
  busy: boolean
  /** 是否已退出或移除 */
  dead: boolean
  /** 关闭流程中等待租约归还 */
  draining: boolean
  /** 空闲回收定时器 */
  idleTimer?: NodeJS.Timeout
  /** 当前租约的退出监听 */
  exitHandlers: Set<(reason: string) => void>
}

/** 等待中的 acquire */
export interface PoolWaiter {
  /** 成功交付租约 */
  resolve(lease: SubprocessWorkerLease): void
  /** 失败结算 */
  reject(error: Error): void
  /** 是否已结算 */
  settled: boolean
  /** 等待超时定时器 */
  timer?: NodeJS.Timeout
}

/** 工作池运行时共享状态 */
export interface PoolRuntimeState {
  /** worker 启动选项 */
  workerOptions: JsonlWorkerOptions
  /** 并发上限 */
  maxSize: number
  /** 空闲回收毫秒 */
  idleTimeoutMs: number
  /** 生命周期计量与退避 */
  lifecycle: SubprocessWorkerPoolLifecycle
  /** 当前 worker 记录 */
  records: Map<string, PoolWorkerRecord>
  /** 排队中的 acquire */
  waiters: PoolWaiter[]
  /** 尚未完成的终止 Promise */
  pendingStops: Set<Promise<void>>
  /** 启动中的 worker 数 */
  creating: number
  /** 未归还租约数 */
  activeLeases: number
  /** worker id 序号 */
  nextWorkerId: number
  /** 是否正在分发等待者 */
  dispatching: boolean
  /** 是否已关闭 */
  isClosed(): boolean
  /** 触发等待者分发 */
  dispatch(): void
  /** 通知关闭进度 */
  onSettled(): void
}

/** 生命周期计量 */
export interface SubprocessWorkerPoolCounters {
  /** 累计创建 worker 数 */
  created: number
  /** 累计意外退出数 */
  crashed: number
  /** 累计重启 worker 数 */
  restarted: number
  /** 空闲回收 worker 数 */
  idleReclaimed: number
  /** 累计请求数 */
  requests: number
  /** 累计失败请求数 */
  failures: number
  /** 累计 acquire 超时数 */
  acquireTimeouts: number
}

/** 生命周期快照 */
export interface SubprocessWorkerLifecycleSnapshot extends SubprocessWorkerPoolCounters {
  /** 当前重启退避毫秒 */
  restartDelayMs: number
}

/** 生命周期选项 */
export interface SubprocessWorkerLifecycleOptions {
  /** 首个重启退避毫秒 */
  restartBackoffMs?: number
  /** 重启退避上限毫秒 */
  maxRestartBackoffMs?: number
}

/** 子进程工作池生命周期 */
export class SubprocessWorkerPoolLifecycle {
  /** 首个重启退避毫秒 */
  private readonly restartBackoffMs: number
  /** 重启退避上限毫秒 */
  private readonly maxRestartBackoffMs: number
  /** 累计创建数 */
  private created = 0
  /** 累计意外退出数 */
  private crashed = 0
  /** 累计重启数 */
  private restarted = 0
  /** 空闲回收数 */
  private idleReclaimed = 0
  /** 累计请求数 */
  private requests = 0
  /** 累计失败请求数 */
  private failures = 0
  /** 累计 acquire 超时数 */
  private acquireTimeouts = 0
  /** 连续崩溃次数 */
  private consecutiveCrashes = 0
  /** 是否存在待补位的退出 worker */
  private replacementPending = false

  constructor(options: SubprocessWorkerLifecycleOptions = {}) {
    this.restartBackoffMs = Math.max(0, options.restartBackoffMs ?? 0)
    this.maxRestartBackoffMs = Math.max(
      this.restartBackoffMs,
      options.maxRestartBackoffMs ?? this.restartBackoffMs,
    )
  }

  /** 开始一次启动并返回是否为补位重启 */
  beginSpawn(): boolean {
    const replacement = this.replacementPending
    this.replacementPending = false
    return replacement
  }

  /** 记录 worker 创建完成 */
  noteCreated(replacement: boolean): void {
    this.created += 1
    if (replacement) {
      this.restarted += 1
    }
  }

  /** 记录启动失败并重新排队补位 */
  noteSpawnFailure(replacement: boolean): void {
    if (replacement) {
      this.replacementPending = true
    }
    this.noteCrash()
  }

  /** 记录 worker 意外退出 */
  noteCrash(): void {
    this.crashed += 1
    this.consecutiveCrashes += 1
    this.replacementPending = true
  }

  /** 记录请求成功并复位退避 */
  noteRequestSucceeded(): void {
    this.requests += 1
    this.consecutiveCrashes = 0
  }

  /** 记录请求失败 */
  noteRequestFailed(): void {
    this.requests += 1
    this.failures += 1
  }

  /** 记录空闲回收 */
  noteIdleReclaimed(): void {
    this.idleReclaimed += 1
  }

  /** 记录 acquire 超时 */
  noteAcquireTimeout(): void {
    this.acquireTimeouts += 1
  }

  /** 当前应等待的重启退避毫秒 */
  nextSpawnDelayMs(): number {
    if (this.consecutiveCrashes === 0 || this.restartBackoffMs === 0) {
      return 0
    }
    const exponent = this.consecutiveCrashes - 1
    return Math.min(this.restartBackoffMs * 2 ** exponent, this.maxRestartBackoffMs)
  }

  /** 等待重启退避（无退避时立即返回） */
  async waitBeforeSpawn(): Promise<void> {
    const delayMs = this.nextSpawnDelayMs()
    if (delayMs <= 0) {
      return
    }
    await new Promise<void>((resolve) => {
      setTimeout(resolve, delayMs)
    })
  }

  /** 导出计量快照 */
  snapshot(): SubprocessWorkerLifecycleSnapshot {
    return {
      created: this.created,
      crashed: this.crashed,
      restarted: this.restarted,
      idleReclaimed: this.idleReclaimed,
      requests: this.requests,
      failures: this.failures,
      acquireTimeouts: this.acquireTimeouts,
      restartDelayMs: this.nextSpawnDelayMs(),
    }
  }
}
