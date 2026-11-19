// info 启动进程注册表：归属管理、重复 id 拒绝、状态列举、单停/全停与退出清理

import {
  LaunchBroker,
  type LaunchBrokerOptions,
  type LaunchExitResult,
  type LaunchProcess,
  type LaunchProcessState,
} from './launchBrokerCore'

export type { LaunchBrokerOptions, LaunchExitResult, LaunchProcess, LaunchProcessState }

/** 注册表选项 */
export type LaunchRegistryOptions = LaunchBrokerOptions

/** 注册表启动输入 */
export interface LaunchRegistryStartInput {
  /** 进程标识 */
  id: string
  /** 归属标识 */
  owner: string
  /** 原始启动请求 */
  request: unknown
}

/** 注册表状态快照 */
export interface LaunchRegistrySnapshot {
  /** 进程标识 */
  id: string
  /** 归属标识 */
  owner: string
  /** 子进程 pid */
  pid: number | undefined
  /** 当前状态 */
  status: LaunchProcessState
  /** 启动时间毫秒 */
  startedAt: number
  /** 提供方 id */
  providerId: string
  /** 可执行命令 */
  command: string
}

/** 注册表错误码 */
export type LaunchRegistryErrorCode = 'duplicate-id' | 'unknown-process' | 'invalid-registration'

/** 注册表错误 */
export class LaunchRegistryError extends Error {
  /** 错误码 */
  readonly code: LaunchRegistryErrorCode

  constructor(code: LaunchRegistryErrorCode, message: string) {
    super(message)
    this.name = 'LaunchRegistryError'
    this.code = code
  }
}

/** 注册表条目 */
interface LaunchRegistryEntry {
  /** 归属标识 */
  owner: string
  /** 进程句柄 */
  process: LaunchProcess
}

/** 启动进程注册表 */
export class LaunchRegistry {
  /** 内部启动代理 */
  private readonly broker: LaunchBroker
  /** 条目表 */
  private readonly entries = new Map<string, LaunchRegistryEntry>()

  constructor(options: LaunchRegistryOptions) {
    this.broker = new LaunchBroker(options)
  }

  /** 当前登记进程数量 */
  get size(): number {
    return this.entries.size
  }

  /** 校验并登记新进程 */
  start(input: LaunchRegistryStartInput): LaunchProcess {
    this.assertStartInput(input)
    if (this.entries.has(input.id)) {
      throw new LaunchRegistryError('duplicate-id', `进程 id 已存在：${input.id}`)
    }
    const proc = this.broker.start(input.request, input.id)
    this.entries.set(input.id, { owner: input.owner, process: proc })
    void proc.wait().then(() => this.cleanup(input.id, proc))
    return proc
  }

  /** 获取指定进程句柄 */
  get(id: string): LaunchProcess | undefined {
    return this.entries.get(id)?.process
  }

  /** 列举进程（可按归属过滤） */
  list(owner?: string): LaunchRegistrySnapshot[] {
    const snapshots: LaunchRegistrySnapshot[] = []
    for (const [id, entry] of this.entries) {
      if (owner !== undefined && entry.owner !== owner) {
        continue
      }
      snapshots.push({
        id,
        owner: entry.owner,
        pid: entry.process.pid,
        status: entry.process.status,
        startedAt: entry.process.startedAt,
        providerId: entry.process.request.providerId,
        command: entry.process.request.command,
      })
    }
    return snapshots
  }

  /** 停止指定进程 */
  async stop(id: string): Promise<LaunchExitResult> {
    const entry = this.entries.get(id)
    if (!entry) {
      throw new LaunchRegistryError('unknown-process', `未知进程：${id}`)
    }
    return entry.process.stop()
  }

  /** 停止全部进程 */
  async stopAll(): Promise<LaunchExitResult[]> {
    const processes = [...this.entries.values()].map((entry) => entry.process)
    return Promise.all(processes.map((proc) => proc.stop()))
  }

  /** 退出后清理对应条目 */
  private cleanup(id: string, proc: LaunchProcess): void {
    const entry = this.entries.get(id)
    if (entry?.process === proc) {
      this.entries.delete(id)
    }
  }

  /** 断言注册输入合法 */
  private assertStartInput(input: LaunchRegistryStartInput): void {
    if (typeof input !== 'object' || input === null) {
      throw new LaunchRegistryError('invalid-registration', '注册输入必须是对象')
    }
    if (typeof input.id !== 'string' || input.id.trim().length === 0) {
      throw new LaunchRegistryError('invalid-registration', '进程 id 必须是非空字符串')
    }
    if (typeof input.owner !== 'string' || input.owner.trim().length === 0) {
      throw new LaunchRegistryError('invalid-registration', '归属标识必须是非空字符串')
    }
  }
}
