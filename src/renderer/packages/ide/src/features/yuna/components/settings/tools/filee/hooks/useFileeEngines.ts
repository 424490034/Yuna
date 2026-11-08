// info Filee 引擎（可选插件）状态
// info 查询引擎清单、安装/移除/取消；安装中按 1.5s 轮询进度

import { useCallback, useEffect, useRef, useState } from 'react'
import {
  useFileeEngineCancel,
  useFileeEngineInstall,
  useFileeEngineRemove,
  useFileeEngines as useFileeEnginesRequest,
} from '../../../../../apis/filee'
import type { FileeEnginesSnapshot } from '../filee.types'

// info 安装中轮询间隔
const ENGINE_POLL_INTERVAL = 1500

// info 引擎控制器
export interface FileeEnginesController {
  /** 引擎快照 */
  snapshot: FileeEnginesSnapshot | null
  /** 是否加载中 */
  loading: boolean
  /** 正在执行操作的引擎 id */
  pendingEngineId: string | null
  /** 重新查询引擎清单 */
  refresh: () => Promise<void>
  /** 安装引擎 */
  install: (engineId: string) => Promise<void>
  /** 移除引擎 */
  remove: (engineId: string) => Promise<void>
  /** 取消安装 */
  cancel: (engineId: string) => Promise<void>
}

// info 引擎 Hook
export function useFileeEngines(active: boolean): FileeEnginesController {
  const [snapshot, setSnapshot] = useState<FileeEnginesSnapshot | null>(null)
  const [loading, setLoading] = useState(true)
  const [pendingEngineId, setPendingEngineId] = useState<string | null>(null)
  const [, enginesRequest] = useFileeEnginesRequest()
  const [, installRequest] = useFileeEngineInstall()
  const [, removeRequest] = useFileeEngineRemove()
  const [, cancelRequest] = useFileeEngineCancel()

  // info 查询引擎清单
  const refresh = useCallback(async (): Promise<void> => {
    const result = await enginesRequest({ data: {} })
    if (result?.data) setSnapshot(result.data)
  }, [enginesRequest])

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

  // info 有引擎安装中且面板可见时轮询
  useEffect(() => {
    if (!active || !snapshot?.installing) return
    const timer = window.setInterval(() => {
      refreshRef.current().catch(() => undefined)
    }, ENGINE_POLL_INTERVAL)
    return () => window.clearInterval(timer)
  }, [active, snapshot?.installing])

  // info 面板由隐藏切回可见时立即刷新一次
  const activeRef = useRef(active)
  useEffect(() => {
    if (active && !activeRef.current) {
      refreshRef.current().catch(() => undefined)
    }
    activeRef.current = active
  }, [active])

  // info 安装引擎
  const install = useCallback(
    async (engineId: string): Promise<void> => {
      setPendingEngineId(engineId)
      try {
        const result = await installRequest({ data: { engineId } })
        if (result?.data) setSnapshot(result.data)
      } finally {
        setPendingEngineId(null)
      }
    },
    [installRequest],
  )

  // info 移除引擎
  const remove = useCallback(
    async (engineId: string): Promise<void> => {
      setPendingEngineId(engineId)
      try {
        const result = await removeRequest({ data: { engineId } })
        if (result?.data) setSnapshot(result.data)
      } finally {
        setPendingEngineId(null)
      }
    },
    [removeRequest],
  )

  // info 取消安装
  const cancel = useCallback(
    async (engineId: string): Promise<void> => {
      setPendingEngineId(engineId)
      try {
        const result = await cancelRequest({ data: { engineId } })
        if (result?.data) setSnapshot(result.data)
      } finally {
        setPendingEngineId(null)
      }
    },
    [cancelRequest],
  )

  return { snapshot, loading, pendingEngineId, refresh, install, remove, cancel }
}
