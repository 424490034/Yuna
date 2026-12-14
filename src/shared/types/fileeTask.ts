// info Filee 转换任务跨进程共享类型
// info 主进程任务状态推送、壁纸窗口进度展示与任务查询共用同一快照口径

// info 转换任务状态
export type FileeTaskStatus = 'queued' | 'running' | 'done' | 'error' | 'cancelled'

// info 单文件转换结果
export interface FileeFileResult {
  /** 源文件路径 */
  source: string
  /** 输出文件路径（成功时） */
  output?: string
  /** 失败原因（失败时） */
  error?: string
  /** 格式清洗结果（前置/后置、是否应用、失败原因） */
  clean?: {
    stage: 'pre' | 'post'
    applied: boolean
    error?: string
  }
  /** 内容美化结果（是否应用、失败原因、演示页数） */
  beautify?: {
    applied: boolean
    error?: string
    /** pptx 目标生成的演示页数 */
    slides?: number
  }
}

// info 任务进度（已完成源文件数 / 总数）
export interface FileeTaskProgress {
  /** 已完成的源文件数 */
  completed: number
  /** 源文件总数 */
  total: number
}

// info 转换任务快照
export interface FileeTaskSnapshot {
  /** 任务 ID */
  taskId: string
  /** 任务类型 */
  kind: 'convert' | 'watch'
  /** 任务状态 */
  status: FileeTaskStatus
  /** 源文件列表 */
  sources: string[]
  /** 目标格式或预设名 */
  target: string
  /** 输出目录 */
  outputDir?: string
  /** 逐文件结果 */
  results: FileeFileResult[]
  /** 任务进度（执行期实时回填） */
  progress?: FileeTaskProgress
  /** 创建时间（epoch ms） */
  createdAt: number
  /** 结束时间（epoch ms） */
  finishedAt?: number
  /** 错误信息 */
  error?: string
}

// info 转换任务事件 IPC 通道（主进程 → 壁纸窗口进度推送）
export const FILEE_TASK_EVENT_CHANNEL = 'filee:task-event'
