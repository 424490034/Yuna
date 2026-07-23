// info JobManager 进度事件 → socket.io 广播桥接
// info 将 JobManager 的进度事件转发到 socket.io，供前端实时监听
// info  jobProgressBridge.ts

import { jobManager } from './JobManager'
import { getSocketIo } from '../../nodeServer/io'

/** socket.io 进度事件名称 */
export const JOB_PROGRESS_EVENT = 'job.progress'

/** 是否已初始化 */
let initialized = false

/** 取消订阅函数 */
let unsubscribe: (() => void) | null = null

/**
 * 初始化进度桥接
 * 将 JobManager 的进度事件转发到 socket.io
 * 幂等，多次调用不会重复初始化
 */
export function initJobProgressBridge(): void {
  if (initialized) return
  initialized = true

  unsubscribe = jobManager.onProgress((jobId, progress, status) => {
    const io = getSocketIo()
    if (io) {
      io.emit(JOB_PROGRESS_EVENT, {
        jobId,
        progress,
        status,
        updatedAt: Date.now(),
      })
    }
  })
}

/**
 * 销毁进度桥接
 * 清理订阅和监听器
 */
export function destroyJobProgressBridge(): void {
  if (unsubscribe) {
    unsubscribe()
    unsubscribe = null
  }
  initialized = false
}