// info 下载批次通知构造
import { createHash } from 'node:crypto'

import type {
  Aria2MonitorTask,
  Aria2NotificationRecord,
} from '../types/monitor'

/** 批次通知基础字段 */
type GroupNotification = Omit<
  Aria2NotificationRecord,
  'id' | 'isRead' | 'sourceKey'
> & {
  /** 幂等键 */
  sourceKey?: string
}

/**
 * 构造批次开始通知
 * @param task 首个开始的任务
 * @returns 通知记录或 null
 */
export function buildGroupStartNotification(
  task: Aria2MonitorTask,
): GroupNotification | null {
  const group = task.group
  if (!group) return null
  return {
    sourceKey: `group:${group.id}:start`,
    category: 'task-start',
    severity: 'info',
    title: `开始下载：${group.title ?? group.id}`,
    body: '',
    gid: task.gid,
    createTime: Date.now(),
    group,
  }
}

/**
 * 构造批次终态总结通知
 * @param tasks 同批次任务
 * @returns 通知记录或 null
 */
export function buildGroupTerminalNotification(
  tasks: Aria2MonitorTask[],
): GroupNotification | null {
  const group = tasks[0]?.group
  if (!group) return null
  const visible = tasks.filter((task) => task.status !== 'removed')
  if (visible.length === 0) return null
  if (visible.some((task) => !['complete', 'error'].includes(task.status))) {
    return null
  }
  const completed = visible.filter((task) => task.status === 'complete').length
  const failed = visible.filter((task) => task.status === 'error').length
  const signature = createHash('sha256')
    .update(
      visible
        .map((task) => `${task.gid}:${task.status}`)
        .sort()
        .join('|'),
    )
    .digest('hex')
    .slice(0, 16)
  return {
    sourceKey: `group:${group.id}:terminal:${signature}`,
    category: failed > 0 ? 'task-error' : 'task-complete',
    severity: failed > 0 ? 'error' : 'info',
    title:
      failed > 0
        ? `${group.title ?? group.id}完成：${completed} 个成功，${failed} 个失败`
        : `${group.title ?? group.id}完成：${completed} 个文件`,
    body: '',
    gid: visible[0].gid,
    createTime: Date.now(),
    group,
  }
}
