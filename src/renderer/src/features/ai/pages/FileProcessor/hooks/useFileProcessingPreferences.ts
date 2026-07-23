// info 文件处理偏好设置 Hook
// 管理处理器覆盖配置的状态，与后端同步

import { useState, useCallback } from 'react'
import {
  useFileProcessorGetOverrides,
  useFileProcessorGetProcessorOverride,
  useFileProcessorUpdateProcessorOverride,
  useFileProcessorUpdateApiKeys,
  useFileProcessorUpdateCapabilityOverride,
  useFileProcessorUpdateOptions,
  useFileProcessorGetMergedConfig,
} from '../../../../../apis/aiRuntime/fileProcessor'

export interface ProcessorOverride {
  apiKeys?: string[]
  capabilities?: Record<string, { apiHost?: string; modelId?: string }>
  options?: Record<string, unknown>
}

export interface MergedProcessorConfig {
  id: string
  displayName: string
  type: string
  feature: string
  apiKey: string
  apiHost: string
  modelId: string
  languages: string[]
  apiKeys: string[]
}

export function useFileProcessingPreferences() {
  const [overrides, setOverrides] = useState<Record<string, ProcessorOverride | undefined>>({})
  const [loading, setLoading] = useState(false)

  const [, fetchOverrides] = useFileProcessorGetOverrides()
  const [, fetchProcessorOverride] = useFileProcessorGetProcessorOverride()
  const [, updateProcessorOverride] = useFileProcessorUpdateProcessorOverride()
  const [, updateApiKeys] = useFileProcessorUpdateApiKeys()
  const [, updateCapabilityOverride] = useFileProcessorUpdateCapabilityOverride()
  const [, updateOptions] = useFileProcessorUpdateOptions()
  const [, fetchMergedConfig] = useFileProcessorGetMergedConfig()

  const loadAllOverrides = useCallback(async () => {
    setLoading(true)
    try {
      const axiosResponse = await fetchOverrides({ data: {} })
      const result = axiosResponse?.data
      if (result?.overrides) {
        setOverrides(result.overrides as Record<string, ProcessorOverride | undefined>)
      }
    } finally {
      setLoading(false)
    }
  }, [fetchOverrides])

  const loadProcessorOverride = useCallback(async (processorId: string) => {
    const axiosResponse = await fetchProcessorOverride({ data: { processorId } })
    const result = axiosResponse?.data
    if (result?.override) {
      setOverrides((prev) => ({ ...prev, [processorId]: result.override as ProcessorOverride }))
    }
    return result?.override as ProcessorOverride | null
  }, [fetchProcessorOverride])

  const saveProcessorOverride = useCallback(async (processorId: string, override: ProcessorOverride) => {
    await updateProcessorOverride({ data: { processorId, override } })
    setOverrides((prev) => ({ ...prev, [processorId]: override }))
  }, [updateProcessorOverride])

  const saveApiKeys = useCallback(async (processorId: string, apiKeys: string[]) => {
    await updateApiKeys({ data: { processorId, apiKeys } })
    setOverrides((prev) => ({
      ...prev,
      [processorId]: { ...prev[processorId], apiKeys },
    }))
  }, [updateApiKeys])

  const saveCapabilityOverride = useCallback(async (
    processorId: string,
    feature: string,
    override: { apiHost?: string; modelId?: string },
  ) => {
    await updateCapabilityOverride({ data: { processorId, feature, override } })
    setOverrides((prev) => ({
      ...prev,
      [processorId]: {
        ...prev[processorId],
        capabilities: {
          ...prev[processorId]?.capabilities,
          [feature]: override,
        },
      },
    }))
  }, [updateCapabilityOverride])

  const saveOptions = useCallback(async (processorId: string, options: Record<string, unknown>) => {
    await updateOptions({ data: { processorId, options } })
    setOverrides((prev) => ({
      ...prev,
      [processorId]: { ...prev[processorId], options },
    }))
  }, [updateOptions])

  const getMergedConfig = useCallback(async (processorId: string, feature: string) => {
    const axiosResponse = await fetchMergedConfig({ data: { processorId, feature } })
    const result = axiosResponse?.data
    return result?.config as MergedProcessorConfig | null
  }, [fetchMergedConfig])

  return {
    overrides,
    loading,
    loadAllOverrides,
    loadProcessorOverride,
    saveProcessorOverride,
    saveApiKeys,
    saveCapabilityOverride,
    saveOptions,
    getMergedConfig,
  }
}