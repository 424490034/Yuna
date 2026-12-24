// info Filee CLI 运行时状态
// info 查询安装快照、下载/取消/移除运行时；下载中按 1s 轮询进度

import { useCallback, useEffect, useRef, useState } from 'react'
import {
  useFileeCliCancelDownload,
  useFileeCliDownload,
  useFileeCliRemove,
  useFileeCliStatus,
} from '../../../../../apis/filee'
import type { FileeCliSnapshot } from '../filee.types'

// info 下载中轮询间隔
const CLI_POLL_INTERVAL = 1000

// info CLI 运行时控制器
export interface FileeCliController {
  /** 安装快照 */
  snapshot: FileeCliSnapshot | null
  /** 是否首次加载中 */
  loading: boolean
  /** 是否有操作进行中 */
  pending: boolean
  /** 重新查询快照 */
  refresh: () => Promise<void>
  /** 触发下载 */
  download: () => Promise<void>
  /** 取消下载 */
  cancel: () => Promise<void>
  /** 移除运行时 */
  remove: () => Promise<void>
}

// info CLI 运行时 Hook
export function useFileeCli(active: boolean): FileeCliController {
  const [snapshot, setSnapshot] = useState<FileeCliSnapshot | null>(null)
  const [loading, setLoading] = useState(true)
  const [pending, setPending] = useState(false)
  const [, statusRequest] = useFileeCliStatus()
  const [, downloadRequest] = useFileeCliDownload()
  const [, cancelRequest] = useFileeCliCancelDownload()
  const [, removeRequest] = useFileeCliRemove()

  // info 查询快照
  const refresh = useCallback(async (): Promise<void> => {
    const result = await statusRequest({ data: {} })
    if (result?.data) setSnapshot(result.data)
  }, [statusRequest])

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

  // info 下载中且面板可见时轮询
  useEffect(() => {
    if (!active || snapshot?.status !== 'downloading') return
    const timer = window.setInterval(() => {
      refreshRef.current().catch(() => undefined)
    }, CLI_POLL_INTERVAL)
    return () => window.clearInterval(timer)
  }, [active, snapshot?.status])

  // info 面板由隐藏切回可见时立即刷新一次
  const activeRef = useRef(active)
  useEffect(() => {
    if (active && !activeRef.current) {
      refreshRef.current().catch(() => undefined)
    }
    activeRef.current = active
  }, [active])

  // info 触发下载
  const download = useCallback(async (): Promise<void> => {
    setPending(true)
    try {
      const result = await downloadRequest({ data: {} })
      if (result?.data) setSnapshot(result.data)
    } finally {
      setPending(false)
    }
  }, [downloadRequest])

  // info 取消下载
  const cancel = useCallback(async (): Promise<void> => {
    setPending(true)
    try {
      const result = await cancelRequest({ data: {} })
      if (result?.data) setSnapshot(result.data)
    } finally {
      setPending(false)
    }
  }, [cancelRequest])

  // info 移除运行时
  const remove = useCallback(async (): Promise<void> => {
    setPending(true)
    try {
      await removeRequest({ data: {} })
      await refreshRef.current()
    } finally {
      setPending(false)
    }
  }, [removeRequest])

  return { snapshot, loading, pending, refresh, download, cancel, remove }
}
