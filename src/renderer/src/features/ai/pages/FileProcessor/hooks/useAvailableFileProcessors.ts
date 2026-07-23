// info 可用处理器列表 Hook
// 获取运行时可用处理器列表及元数据

import { useState, useCallback, useEffect } from 'react'
import { useFileProcessorGetAvailableProcessors } from '../../../../../apis/aiRuntime/fileProcessor'

export interface AvailableProcessor {
  id: string
  feature: string
  displayName: string
  available: boolean
  type: string
  icon: string
  description: string
  apiKeyWebsite?: string
}

export function useAvailableFileProcessors(feature?: string) {
  const [processors, setProcessors] = useState<AvailableProcessor[]>([])
  const [loading, setLoading] = useState(false)
  const [, fetchProcessors] = useFileProcessorGetAvailableProcessors()

  const load = useCallback(async (f?: string) => {
    setLoading(true)
    try {
      const axiosResponse = await fetchProcessors({ data: { feature: f } })
      const result = axiosResponse?.data
      if (result?.processors) {
        setProcessors(result.processors as AvailableProcessor[])
      }
    } finally {
      setLoading(false)
    }
  }, [fetchProcessors])

  useEffect(() => {
    load(feature)
  }, [feature, load])

  const refresh = useCallback(() => {
    load(feature)
  }, [feature, load])

  return { processors, loading, refresh }
}