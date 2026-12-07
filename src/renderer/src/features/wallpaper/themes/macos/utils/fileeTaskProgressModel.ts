// info 壁纸窗口文件转换进度模型
// info 维护进行中任务列表：创建/更新/移除，终态任务从进度框移除

import type { FileeTaskSnapshot, FileeTaskStatus } from '../../../../../../../shared/types/fileeTask'

// info 进度框展示数据
export interface FileeTaskProgressItem {
  /** 任务 ID */
  taskId: string
  /** 目标格式 */
  target: string
  /** 已完成文件数 */
  completed: number
  /** 待转换文件数 */
  total: number
  /** 进行中状态 */
  status: 'queued' | 'running'
  /** 任务创建时间（epoch ms） */
  createdAt: number
}

// info 是否为进行中状态
export function isActiveFileeTask(status: FileeTaskStatus): boolean {
  return status === 'queued' || status === 'running'
}

// info 统计已完成的源文件数（优先取实时进度，回退逐文件结果）
function resolveCompleted(task: FileeTaskSnapshot): number {
  if (task.progress) return task.progress.completed
  return task.results.filter((item) => Boolean(item.output) || Boolean(item.error)).length
}

// info 任务快照 → 进度框数据
export function toProgressItem(task: FileeTaskSnapshot): FileeTaskProgressItem {
  return {
    taskId: task.taskId,
    target: task.target,
    completed: resolveCompleted(task),
    total: task.sources.length,
    status: task.status === 'queued' ? 'queued' : 'running',
    createdAt: task.createdAt,
  }
}

/**
 * 按任务事件更新进度列表
 * @param current 当前进度列表
 * @param task 任务快照
 * @returns 更新后的进度列表
 */
export function upsertProgressItems(
  current: FileeTaskProgressItem[],
  task: FileeTaskSnapshot,
): FileeTaskProgressItem[] {
  if (task.kind !== 'convert') return current
  if (!isActiveFileeTask(task.status)) {
    return current.filter((item) => item.taskId !== task.taskId)
  }
  const nextItem = toProgressItem(task)
  const index = current.findIndex((item) => item.taskId === task.taskId)
  if (index < 0) return [...current, nextItem]
  const next = [...current]
  next[index] = nextItem
  return next
}

/**
 * 合并首帧快照中的进行中任务（仅补充，不删除已有事件结果）
 * @param current 当前进度列表
 * @param tasks 任务列表
 * @returns 更新后的进度列表
 */
export function mergeSeedProgressItems(
  current: FileeTaskProgressItem[],
  tasks: FileeTaskSnapshot[],
): FileeTaskProgressItem[] {
  return tasks.reduce((acc, task) => upsertProgressItems(acc, task), current)
}
