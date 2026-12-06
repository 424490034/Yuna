// info 下载中心任务来源注册表
// info 以 gid 为键记录 IDE 内部下载来源，下载中心列表与监控事件据此展示徽标

import fs from 'node:fs'
import path from 'node:path'

import { app } from 'electron'

import { isDownloadTaskSourceId, type DownloadTaskSourceId } from '../../../shared/download/taskSource'
import {
  isDownloadTaskGroupMeta,
  type DownloadTaskGroupMeta,
} from '../../../shared/download/taskGroup'
import { aiLogger } from '../logger'

/** 任务来源条目 */
interface TaskSourceEntry {
  /** 下载来源 */
  source: DownloadTaskSourceId
  /** 下载批次 */
  group?: DownloadTaskGroupMeta
  /** 登记时间 */
  createdAt: number
}

/** 持久化结构 */
interface TaskSourceFile {
  /** 结构版本 */
  version: 1
  /** gid -> 来源、批次与登记时间 */
  entries: Record<string, TaskSourceEntry>
}

/** 来源保留时长（毫秒） */
const SOURCE_RETENTION_MS = 7 * 24 * 60 * 60 * 1000

/** 落地写入延迟（毫秒） */
const FLUSH_DELAY_MS = 300

/** 任务来源注册表 */
export class TaskSourceRegistry {
  /** 持久化文件路径 */
  private readonly filePath: string
  /** 内存条目 */
  private entries = new Map<string, TaskSourceEntry>()
  /** 是否已从磁盘加载 */
  private loaded = false
  /** 待写入定时器 */
  private flushTimer: NodeJS.Timeout | null = null

  /**
   * @param filePath 持久化文件路径
   */
  constructor(filePath: string) {
    this.filePath = filePath
  }

  /**
   * 登记任务来源
   * @param gid aria2 任务标识
   * @param source 下载来源
   * @param group 下载批次
   */
  register(gid: string, source: DownloadTaskSourceId, group?: DownloadTaskGroupMeta): void {
    if (!gid) return
    this.ensureLoaded()
    this.entries.set(gid, {
      source,
      ...(group && isDownloadTaskGroupMeta(group) ? { group } : {}),
      createdAt: Date.now(),
    })
    this.scheduleFlush()
  }

  /**
   * 读取任务来源
   * @param gid 任务标识
   * @returns 来源标识，未登记时返回 undefined
   */
  get(gid: string): DownloadTaskSourceId | undefined {
    return this.getEntry(gid)?.source
  }

  /**
   * 读取任务来源条目
   * @param gid 任务标识
   * @returns 来源条目，未登记时返回 undefined
   */
  getEntry(gid: string): TaskSourceEntry | undefined {
    if (!gid) return undefined
    this.ensureLoaded()
    return this.entries.get(gid)
  }

  /**
   * 读取任务批次
   * @param gid 任务标识
   * @returns 批次元数据，未登记时返回 undefined
   */
  getGroup(gid: string): DownloadTaskGroupMeta | undefined {
    return this.getEntry(gid)?.group
  }

  /**
   * 为任务对象附加来源与批次字段
   * @param task 含 gid 的任务对象
   * @returns 原对象（附加 source 与 group）
   */
  decorate<T extends { gid: string }>(
    task: T,
  ): T & { source?: DownloadTaskSourceId; group?: DownloadTaskGroupMeta } {
    const entry = this.getEntry(task.gid)
    if (!entry) return task
    return {
      ...task,
      source: entry.source,
      ...(entry.group ? { group: entry.group } : {}),
    }
  }

  /**
   * 为任务列表附加来源与批次字段
   * @param tasks 任务列表
   * @returns 附加来源与批次后的任务列表
   */
  decorateList<T extends { gid: string }>(
    tasks: T[],
  ): Array<T & { source?: DownloadTaskSourceId; group?: DownloadTaskGroupMeta }> {
    return tasks.map((task) => this.decorate(task))
  }

  /**
   * 删除任务来源
   * @param gid 任务标识
   */
  forget(gid: string): void {
    if (!gid) return
    this.ensureLoaded()
    if (this.entries.delete(gid)) this.scheduleFlush()
  }

  /** 立即写入磁盘（测试与退出前使用） */
  flushNow(): void {
    this.ensureLoaded()
    if (this.flushTimer) {
      clearTimeout(this.flushTimer)
      this.flushTimer = null
    }
    this.flush()
  }

  /** 从磁盘加载并清理过期条目 */
  private ensureLoaded(): void {
    if (this.loaded) return
    this.loaded = true
    try {
      const raw = fs.readFileSync(this.filePath, 'utf8')
      const parsed = JSON.parse(raw) as Partial<TaskSourceFile>
      if (parsed.version !== 1 || !parsed.entries || typeof parsed.entries !== 'object') return
      const cutoff = Date.now() - SOURCE_RETENTION_MS
      for (const [gid, entry] of Object.entries(parsed.entries)) {
        if (!entry || !isDownloadTaskSourceId(entry.source)) continue
        if (typeof entry.createdAt !== 'number' || entry.createdAt < cutoff) continue
        this.entries.set(gid, {
          source: entry.source,
          ...(isDownloadTaskGroupMeta(entry.group) ? { group: entry.group } : {}),
          createdAt: entry.createdAt,
        })
      }
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
        aiLogger.warn('[download-center] task source registry load failed', error)
      }
    }
  }

  /** 延迟写入磁盘 */
  private scheduleFlush(): void {
    if (this.flushTimer) return
    this.flushTimer = setTimeout(() => {
      this.flushTimer = null
      this.flush()
    }, FLUSH_DELAY_MS)
    this.flushTimer.unref?.()
  }

  /** 原子写入磁盘并清理过期条目 */
  private flush(): void {
    try {
      const cutoff = Date.now() - SOURCE_RETENTION_MS
      const entries: TaskSourceFile['entries'] = {}
      for (const [gid, entry] of this.entries) {
        if (entry.createdAt < cutoff) {
          this.entries.delete(gid)
          continue
        }
        entries[gid] = entry
      }
      fs.mkdirSync(path.dirname(this.filePath), { recursive: true })
      const tmp = `${this.filePath}.tmp`
      fs.writeFileSync(tmp, JSON.stringify({ version: 1, entries }), 'utf8')
      fs.rmSync(this.filePath, { force: true })
      fs.renameSync(tmp, this.filePath)
    } catch (error) {
      aiLogger.warn('[download-center] task source registry flush failed', error)
    }
  }
}

/** 进程级注册表（懒加载，避免测试环境触发 electron） */
let registry: TaskSourceRegistry | null = null

/** 获取进程级注册表 */
export function getTaskSourceRegistry(): TaskSourceRegistry {
  if (!registry) {
    registry = new TaskSourceRegistry(path.join(app.getPath('userData'), 'download-center', 'task-sources.json'))
  }
  return registry
}

/**
 * 登记任务来源（便捷函数）
 * @param gid 任务标识
 * @param source 下载来源
 * @param group 下载批次
 */
export function registerTaskSource(
  gid: string,
  source: DownloadTaskSourceId,
  group?: DownloadTaskGroupMeta,
): void {
  getTaskSourceRegistry().register(gid, source, group)
}

/**
 * 为任务列表附加来源与批次（便捷函数）
 * @param tasks 任务列表
 * @returns 附加来源与批次后的任务列表
 */
export function decorateTaskSources<T extends { gid: string }>(
  tasks: T[],
): Array<T & { source?: DownloadTaskSourceId; group?: DownloadTaskGroupMeta }> {
  return getTaskSourceRegistry().decorateList(tasks)
}
