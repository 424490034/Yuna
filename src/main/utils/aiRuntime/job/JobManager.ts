/**
 * 作业管理器
 * 管理文件处理作业的生命周期：创建、执行、取消、查询
 * 支持 background（直接执行）和 remote-poll（远程轮询）两种模式
 * 支持进度事件广播（通过 socket.io 和内存监听器）
 */
import {
  Job,
  CreateJobOptions,
  UpdateJobOptions,
  ListJobsOptions,
  JobProgressCallback,
} from './types'
import { FileProcessorHandler } from '../inference/FileProcessorHandler'
import { fileProcessorRegistry } from '../inference/FileProcessorRegistry'

/** 进度事件监听器 */
export type ProgressListener = (jobId: string, progress: number, status: string) => void

/** 队列深度统计 */
export interface FileJobQueueStats {
  total: number
  pending: number
  running: number
  completed: number
  failed: number
  cancelled: number
}

/** 生成唯一作业 ID */
function generateId(): string {
  return `job_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`
}

/** 终态作业默认保留时长（毫秒） */
const JOB_TERMINAL_RETENTION_MS = 30 * 60 * 1000

/** 定时维护间隔（毫秒） */
const JOB_MAINTENANCE_INTERVAL_MS = 5 * 60 * 1000

/** 内存中保留的作业上限，超出时淘汰最旧的终态作业 */
const JOB_MAX_TRACKED = 1000

class JobManager {
  private jobs = new Map<string, Job>()
  private abortControllers = new Map<string, AbortController>()
  private progressListeners = new Set<ProgressListener>()
  private maintenanceTimer: ReturnType<typeof setInterval> | null = null

  /**
   * 订阅进度事件
   * @returns 取消订阅函数
   */
  onProgress(listener: ProgressListener): () => void {
    this.progressListeners.add(listener)
    return () => this.progressListeners.delete(listener)
  }

  /**
   * 通知所有进度监听器
   */
  private notifyProgress(jobId: string, progress: number, status: string): void {
    for (const listener of this.progressListeners) {
      try {
        listener(jobId, progress, status)
      } catch {
        // 单个监听器异常不影响其他监听器
      }
    }
  }

  /**
   * 创建并执行一个作业
   * @param options 作业创建参数
   * @param onProgress 进度回调（可选）
   * @returns 作业 ID
   */
  async createAndStart(
    options: CreateJobOptions,
    onProgress?: JobProgressCallback,
  ): Promise<string> {
    const jobId = generateId()
    const abortController = new AbortController()

    const job: Job = {
      id: jobId,
      mode: options.mode,
      status: 'pending',
      progress: 0,
      feature: options.feature,
      processorId: options.processorId,
      filePath: options.filePath,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    }

    this.jobs.set(jobId, job)
    this.abortControllers.set(jobId, abortController)

    // 首次创建作业时启动定时维护，避免终态作业无限累积
    this.ensureMaintenance()

    // 异步执行，不阻塞调用者
    this.executeJob(jobId, options, abortController.signal, onProgress).catch(() => {
      // 异常已在 executeJob 内部处理
    })

    return jobId
  }

  /** 启动定时维护（解除引用，不阻止进程退出） */
  private ensureMaintenance(): void {
    if (this.maintenanceTimer) return
    this.maintenanceTimer = setInterval(() => {
      this.runMaintenance()
    }, JOB_MAINTENANCE_INTERVAL_MS)
    ;(this.maintenanceTimer as { unref?: () => void }).unref?.()
  }

  /** 定时维护：按保留时长清理终态作业并收缩到内存上限 */
  private runMaintenance(): void {
    this.cleanup(JOB_TERMINAL_RETENTION_MS)
    this.trimToLimit()
  }

  /** 淘汰超出上限的最旧终态作业 */
  private trimToLimit(): void {
    if (this.jobs.size <= JOB_MAX_TRACKED) return

    const terminal = Array.from(this.jobs.values())
      .filter(
        (job) =>
          job.status === 'completed' ||
          job.status === 'failed' ||
          job.status === 'cancelled',
      )
      .sort((a, b) => a.updatedAt - b.updatedAt)

    for (const job of terminal) {
      if (this.jobs.size <= JOB_MAX_TRACKED) break
      this.jobs.delete(job.id)
    }
  }

  /** 获取队列深度统计 */
  getQueueStats(): FileJobQueueStats {
    const stats: FileJobQueueStats = {
      total: this.jobs.size,
      pending: 0,
      running: 0,
      completed: 0,
      failed: 0,
      cancelled: 0,
    }
    for (const job of this.jobs.values()) {
      stats[job.status] += 1
    }
    return stats
  }

  /**
   * 执行作业
   */
  private async executeJob(
    jobId: string,
    options: CreateJobOptions,
    signal: AbortSignal,
    onProgress?: JobProgressCallback,
  ): Promise<void> {
    const updateJob = (update: UpdateJobOptions) => {
      const job = this.jobs.get(jobId)
      if (!job) return
      Object.assign(job, update, { updatedAt: Date.now() })
      // 通知进度监听器
      if (update.progress !== undefined || update.status !== undefined) {
        this.notifyProgress(
          jobId,
          update.progress ?? job.progress,
          update.status ?? job.status,
        )
      }
    }

    try {
      // 更新状态为运行中
      updateJob({ status: 'running', progress: 0 })

      // 获取处理器
      const handler = fileProcessorRegistry.get(options.processorId)
      if (!handler) {
        throw new Error(`Processor ${options.processorId} not found`)
      }

      // 检查取消
      if (signal.aborted) {
        updateJob({ status: 'cancelled' })
        return
      }

      // 进度回调包装
      const progressCallback: JobProgressCallback = (progress: number) => {
        updateJob({ progress })
        onProgress?.(progress)
      }

      let result: string

      if (options.mode === 'remote-poll') {
        // remote-poll 模式：异步轮询
        result = await this.executeRemotePoll(handler, options, signal, progressCallback)
      } else {
        // background 模式：直接执行
        result = await this.executeBackground(handler, options, signal, progressCallback)
      }

      // 取消已请求时不得落为完成态，避免处理器忽略中止信号造成状态错乱
      if (signal.aborted) {
        updateJob({ status: 'cancelled' })
        return
      }

      // 更新为完成状态
      updateJob({ status: 'completed', progress: 100, result })
    } catch (err) {
      if (signal.aborted) {
        // 取消导致的错误，标记为已取消
        const job = this.jobs.get(jobId)
        if (job) job.status = 'cancelled'
      } else {
        updateJob({
          status: 'failed',
          error: err instanceof Error ? err.message : String(err),
        })
      }
    } finally {
      this.abortControllers.delete(jobId)
    }
  }

  /**
   * background 模式执行
   */
  private async executeBackground(
    handler: FileProcessorHandler,
    options: CreateJobOptions,
    signal: AbortSignal,
    onProgress: JobProgressCallback,
  ): Promise<string> {
    if (options.feature === 'image_to_text') {
      const result = await handler.imageToText(options.filePath, options.options, signal, onProgress)
      return result.text
    } else {
      const result = await handler.documentToMarkdown(options.filePath, options.options, signal, onProgress)
      return result.markdown
    }
  }

  /**
   * remote-poll 模式执行
   * 对于不支持 remote-poll 的处理器，降级为 background 模式
   */
  private async executeRemotePoll(
    handler: FileProcessorHandler,
    options: CreateJobOptions,
    signal: AbortSignal,
    onProgress: JobProgressCallback,
  ): Promise<string> {
    // 检查处理器是否支持 remote-poll（通过检查 options 中的 remotePoll 标记）
    const isRemotePollSupported = options.options?.remotePoll === true

    if (!isRemotePollSupported) {
      // 不支持 remote-poll 的处理器降级为 background 模式
      return this.executeBackground(handler, options, signal, onProgress)
    }

    // 远程轮询模式
    // 先执行 startRemote 获取远程任务 ID
    if (options.feature === 'document_to_markdown') {
      // 对于 document_to_markdown，使用 background 模式执行（远程 API 已在 handler 中处理轮询）
      onProgress(10)
      const result = await handler.documentToMarkdown(options.filePath, options.options, signal, onProgress)
      return result.markdown
    } else {
      const result = await handler.imageToText(options.filePath, options.options, signal, onProgress)
      return result.text
    }
  }

  /**
   * 取消作业
   */
  cancel(jobId: string): boolean {
    const job = this.jobs.get(jobId)
    if (!job) return false
    if (
      job.status === 'completed' ||
      job.status === 'failed' ||
      job.status === 'cancelled'
    ) {
      return false
    }

    const abortController = this.abortControllers.get(jobId)
    if (abortController) {
      abortController.abort()
    }
    job.status = 'cancelled'
    job.updatedAt = Date.now()
    this.abortControllers.delete(jobId)
    this.notifyProgress(jobId, job.progress, 'cancelled')
    return true
  }

  /**
   * 获取作业状态
   */
  getJob(jobId: string): Job | undefined {
    return this.jobs.get(jobId)
  }

  /**
   * 查询作业列表
   */
  listJobs(options?: ListJobsOptions): Job[] {
    let result = Array.from(this.jobs.values())

    if (options) {
      if (options.status && options.status.length > 0) {
        result = result.filter((j) => options.status!.includes(j.status))
      }
      if (options.feature) {
        result = result.filter((j) => j.feature === options.feature)
      }
      if (options.processorId) {
        result = result.filter((j) => j.processorId === options.processorId)
      }
    }

    // 按创建时间降序排列
    return result.sort((a, b) => b.createdAt - a.createdAt)
  }

  /**
   * 清理已完成的作业（超过指定时间）
   */
  cleanup(maxAgeMs: number = 30 * 60 * 1000): void {
    const now = Date.now()
    for (const [id, job] of this.jobs.entries()) {
      if (job.status === 'completed' || job.status === 'failed' || job.status === 'cancelled') {
        if (now - job.updatedAt > maxAgeMs) {
          this.jobs.delete(id)
        }
      }
    }
  }
}

/** 全局单例 */
export const jobManager = new JobManager()