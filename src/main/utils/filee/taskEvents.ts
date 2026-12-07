// info Filee 任务变化事件总线
// info 任务管理器在状态迁移时广播任务，供通知器等旁路能力订阅

import type { FileeTask } from './types'

// info 任务变化监听器
export type FileeTaskChangeListener = (task: FileeTask) => void

// info 监听器集合
const listeners = new Set<FileeTaskChangeListener>()

/**
 * 订阅任务变化
 * @param listener 监听器
 * @returns 取消订阅函数
 */
export function onFileeTaskChange(listener: FileeTaskChangeListener): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

/**
 * 广播任务变化
 * @param task 任务记录
 */
export function emitFileeTaskChange(task: FileeTask): void {
  for (const listener of listeners) {
    try {
      listener(task)
    } catch {
      // info 单个监听器异常不影响任务主线
    }
  }
}
