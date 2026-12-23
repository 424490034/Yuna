// info Filee 设置与目录状态
// info 读取运行时/引擎/配置目录，保存自定义安装目录

import { useCallback, useEffect, useRef, useState } from 'react'
import { useFileeSettingsGet, useFileeSettingsSave } from '../../../../../apis/filee'
import type { FileeSettingsResponse } from '../filee.types'

// info 设置控制器
export interface FileeSettingsController {
  /** 设置快照 */
  settings: FileeSettingsResponse | null
  /** 是否加载中 */
  loading: boolean
  /** 是否保存中 */
  saving: boolean
  /** 重新读取设置 */
  refresh: () => Promise<void>
  /** 保存设置（安装目录或模型处理开关） */
  save: (patch: string | { installDir?: string; cleanEnabled?: boolean; beautifyEnabled?: boolean; pdfPreferLibreOffice?: boolean }) => Promise<FileeSettingsResponse>
}

// info Filee 设置 Hook
export function useFileeSettings(active = true): FileeSettingsController {
  const [settings, setSettings] = useState<FileeSettingsResponse | null>(null)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [, settingsGet] = useFileeSettingsGet()
  const [, settingsSave] = useFileeSettingsSave()

  // info 重新读取设置
  const refresh = useCallback(async (): Promise<void> => {
    const result = await settingsGet({ data: {} })
    if (result?.data) setSettings(result.data)
  }, [settingsGet])

  // info 最新刷新函数引用，供挂载 effect 持有
  const refreshRef = useRef(refresh)
  refreshRef.current = refresh

  // info 首次挂载/面板重新激活时读取设置（辅助模型配置可能在通用设置中变更）
  useEffect(() => {
    if (!active) return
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
  }, [active])

  // info 保存设置（字符串视为安装目录，对象按字段保存）
  const save = useCallback(
    async (
      patch: string | {
        installDir?: string
        cleanEnabled?: boolean
        beautifyEnabled?: boolean
        pdfPreferLibreOffice?: boolean
      },
    ): Promise<FileeSettingsResponse> => {
      setSaving(true)
      try {
        const body = typeof patch === 'string' ? { installDir: patch } : patch
        const result = await settingsSave({ data: body })
        const next = result.data
        setSettings(next)
        return next
      } finally {
        setSaving(false)
      }
    },
    [settingsSave],
  )

  return { settings, loading, saving, refresh, save }
}
