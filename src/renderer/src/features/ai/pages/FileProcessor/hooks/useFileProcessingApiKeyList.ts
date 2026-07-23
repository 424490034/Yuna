// info API Key 列表管理 Hook
// 管理 API Key 的编辑、添加、删除、校验等操作

import { useState, useCallback } from 'react'
import { normalizeApiKeys, validateApiKey } from '../utils/fileProcessingApiKeys'

export interface ApiKeyItem {
  key: string
  editing: boolean
  editValue: string
}

export function useFileProcessingApiKeyList(
  initialKeys: string[] = [],
  onSave: (keys: string[]) => Promise<void>,
) {
  const [items, setItems] = useState<ApiKeyItem[]>(() =>
    initialKeys.map((k) => ({ key: k, editing: false, editValue: k })),
  )
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  /** 开始编辑某项 */
  const startEdit = useCallback((index: number) => {
    setItems((prev) =>
      prev.map((item, i) =>
        i === index ? { ...item, editing: true, editValue: item.key } : item,
      ),
    )
    setError(null)
  }, [])

  /** 取消编辑某项 */
  const cancelEdit = useCallback((index: number) => {
    setItems((prev) =>
      prev.map((item, i) =>
        i === index ? { ...item, editing: false, editValue: item.key } : item,
      ),
    )
    setError(null)
  }, [])

  /** 更新编辑中的值 */
  const updateEditValue = useCallback((index: number, value: string) => {
    setItems((prev) =>
      prev.map((item, i) =>
        i === index ? { ...item, editValue: value } : item,
      ),
    )
    setError(null)
  }, [])

  /** 保存编辑 */
  const saveEdit = useCallback(async (index: number) => {
    const item = items[index]
    if (!item) return

    const existingKeys = items.map((i) => i.key).filter((_, i) => i !== index)
    const validationError = validateApiKey(item.editValue, existingKeys)
    if (validationError) {
      setError(validationError)
      return
    }

    const newKeys = items.map((i) => i.key)
    newKeys[index] = item.editValue.trim()
    const normalized = normalizeApiKeys(newKeys)

    setSaving(true)
    try {
      await onSave(normalized)
      setItems(normalized.map((k) => ({ key: k, editing: false, editValue: k })))
      setError(null)
    } finally {
      setSaving(false)
    }
  }, [items, onSave])

  /** 添加新 Key */
  const addKey = useCallback(() => {
    setItems((prev) => [...prev, { key: '', editing: true, editValue: '' }])
    setError(null)
  }, [])

  /** 删除 Key */
  const removeKey = useCallback(async (index: number) => {
    const newKeys = items.filter((_, i) => i !== index).map((i) => i.key)
    const normalized = normalizeApiKeys(newKeys)

    setSaving(true)
    try {
      await onSave(normalized)
      setItems(normalized.map((k) => ({ key: k, editing: false, editValue: k })))
      setError(null)
    } finally {
      setSaving(false)
    }
  }, [items, onSave])

  /** 复制 Key 到剪贴板 */
  const copyKey = useCallback(async (key: string) => {
    try {
      await navigator.clipboard.writeText(key)
    } catch {
      // 静默处理复制失败
    }
  }, [])

  return {
    items,
    error,
    saving,
    startEdit,
    cancelEdit,
    updateEditValue,
    saveEdit,
    addKey,
    removeKey,
    copyKey,
  }
}