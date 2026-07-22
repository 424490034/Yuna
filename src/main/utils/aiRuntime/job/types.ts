/**
 * 作业类型定义
 * 对应 cherry-studio 的 Job 系统，适配 yuan-platform 的简化架构
 */

/** 作业执行模式 */
export type JobExecutionMode = 'background' | 'remote-poll'

/** 作业状态 */
export type JobStatus = 'pending' | 'running' | 'completed' | 'failed' | 'cancelled'

/** 文件处理器能力类型 */
export type JobFeature = 'image_to_text' | 'document_to_markdown'

/** 作业进度回调 */
export type JobProgressCallback = (progress: number) => void

/** 作业定义 */
export interface Job {
  /** 作业唯一标识 */
  id: string
  /** 执行模式 */
  mode: JobExecutionMode
  /** 当前状态 */
  status: JobStatus
  /** 进度（0-100） */
  progress: number
  /** 处理器能力类型 */
  feature: JobFeature
  /** 处理器 ID */
  processorId: string
  /** 要处理的文件路径 */
  filePath: string
  /** 处理结果（文本或 markdown） */
  result?: string
  /** 错误信息 */
  error?: string
  /** 创建时间（毫秒时间戳） */
  createdAt: number
  /** 更新时间（毫秒时间戳） */
  updatedAt: number
  /** 用于 remote-poll 的远程任务 ID */
  remoteTaskId?: string
  /** 远程任务上下文（用于跨重启恢复） */
  remoteContext?: Record<string, unknown>
}

/** 作业创建参数 */
export interface CreateJobOptions {
  mode: JobExecutionMode
  feature: JobFeature
  processorId: string
  filePath: string
  options?: Record<string, unknown>
}

/** 作业更新参数 */
export interface UpdateJobOptions {
  status?: JobStatus
  progress?: number
  result?: string
  error?: string
  remoteTaskId?: string
  remoteContext?: Record<string, unknown>
}

/** 作业列表查询参数 */
export interface ListJobsOptions {
  status?: JobStatus[]
  feature?: JobFeature
  processorId?: string
}