// info 壁纸窗口文件转换进度订阅
// info 主进程推送任务事件实时更新进度框，首帧经任务列表补齐进行中任务

import { useEffect, useRef, useState } from 'react'
import { FILEE_TASK_EVENT_CHANNEL, type FileeTaskSnapshot } from '../../../../../../../shared/types/fileeTask'
import { useFileeTaskList } from '../../../../../apis/filee'
import {
  isActiveFileeTask,
  mergeSeedProgressItems,
  upsertProgressItems,
  type FileeTaskProgressItem,
} from '../utils/fileeTaskProgressModel'

// info 壁纸窗口文件转换进度
export function useFileeTaskProgress(): FileeTaskProgressItem[] {
  const [items, setItems] = useState<FileeTaskProgressItem[]>([])
  const [, taskListRequest] = useFileeTaskList()
  // info 已收到终态的任务，防首帧列表竞态把已完成任务重新加回
  const settledTaskIdsRef = useRef<Set<string>>(new Set())

  // info 订阅主进程任务事件
  useEffect(() => {
    const subscribe = window.electron?.ipcRenderer?.on
    if (typeof subscribe !== 'function') return
    const off = subscribe<FileeTaskSnapshot>(FILEE_TASK_EVENT_CHANNEL, (task) => {
      if (!task || typeof task.taskId !== 'string') return
      if (task.kind !== 'convert') return
      if (!isActiveFileeTask(task.status)) {
        settledTaskIdsRef.current.add(task.taskId)
      }
      setItems((prev) => upsertProgressItems(prev, task))
    })
    return () => {
      off?.()
    }
  }, [])

  // info 首帧补齐进行中任务
  useEffect(() => {
    let cancelled = false
    void taskListRequest({ data: { limit: 20 } })
      .then((res) => {
        if (cancelled) return
        const tasks = res?.data?.tasks
        if (!Array.isArray(tasks)) return
        const pending = tasks.filter((task) => !settledTaskIdsRef.current.has(task.taskId))
        setItems((prev) => mergeSeedProgressItems(prev, pending))
      })
      .catch(() => undefined)
    return () => {
      cancelled = true
    }
  }, [taskListRequest])

  return items
}
