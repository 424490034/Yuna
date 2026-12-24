// info Filee 任务列表
// info 查询最近任务、取消任务；存在活动任务且面板可见时按 2s 轮询

import { useCallback, useEffect, useRef, useState } from 'react'
import { useFileeTaskCancel, useFileeTaskList } from '../../../../../apis/filee'
import { isActiveTaskStatus } from '../fileeFormat'
import type { FileeTask } from '../filee.types'

// info 任务轮询间隔
const TASK_POLL_INTERVAL = 2000

// info 任务列表条数
const TASK_LIST_LIMIT = 20

// info 任务控制器
export interface FileeTasksController {
  /** 任务列表 */
  tasks: FileeTask[]
  /** 是否加载中 */
  loading: boolean
  /** 正在取消的任务 id */
  pendingTaskId: string | null
  /** 重新查询任务 */
  refresh: () => Promise<void>
  /** 取消任务 */
  cancel: (taskId: string) => Promise<void>
}

// info 任务 Hook
export function useFileeTasks(active: boolean): FileeTasksController {
  const [tasks, setTasks] = useState<FileeTask[]>([])
  const [loading, setLoading] = useState(true)
  const [pendingTaskId, setPendingTaskId] = useState<string | null>(null)
  const [, listRequest] = useFileeTaskList()
  const [, cancelRequest] = useFileeTaskCancel()

  // info 查询任务列表
  const refresh = useCallback(async (): Promise<void> => {
    const result = await listRequest({ data: { limit: TASK_LIST_LIMIT } })
    if (result?.data?.tasks) setTasks(result.data.tasks)
  }, [listRequest])

  // info 最新刷新函数引用，供轮询 effect 持有
  const refreshRef = useRef(refresh)
  refreshRef.current = refresh

  // info 挂载时查询一次
  useEffect(() => {
    let mounted = true
    void refreshRef
      .current()
      .catch(() => undefined)
      .finally(() => {
        if (mounted) setLoading(false)
      })
    return () => {
      mounted = false
    }
  }, [])

  // info 是否存在活动任务（决定轮询）
  const hasActiveTask = tasks.some((task) => isActiveTaskStatus(task.status))

  // info 存在活动任务且面板可见时轮询
  useEffect(() => {
    if (!active || !hasActiveTask) return
    const timer = window.setInterval(() => {
      refreshRef.current().catch(() => undefined)
    }, TASK_POLL_INTERVAL)
    return () => window.clearInterval(timer)
  }, [active, hasActiveTask])

  // info 面板由隐藏切回可见时立即刷新一次
  const activeRef = useRef(active)
  useEffect(() => {
    if (active && !activeRef.current) {
      refreshRef.current().catch(() => undefined)
    }
    activeRef.current = active
  }, [active])

  // info 取消任务
  const cancel = useCallback(
    async (taskId: string): Promise<void> => {
      setPendingTaskId(taskId)
      try {
        await cancelRequest({ data: { taskId } })
        await refreshRef.current()
      } finally {
        setPendingTaskId(null)
      }
    },
    [cancelRequest],
  )

  return { tasks, loading, pendingTaskId, refresh, cancel }
}
