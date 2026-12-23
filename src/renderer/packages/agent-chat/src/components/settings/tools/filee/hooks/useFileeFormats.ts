// info Filee 格式清单
// info 懒加载格式矩阵，按源文件扩展名求可选目标交集

import { useCallback, useMemo, useState } from 'react'
import { useFileeFormats as useFileeFormatsRequest } from '../../../../../apis/filee'
import type { FileeFormatEntry } from '../filee.types'

// info 格式控制器
export interface FileeFormatsController {
  /** 全量格式清单 */
  formats: FileeFormatEntry[]
  /** 数据来源 */
  source: 'cli' | 'builtin' | null
  /** 是否加载中 */
  loading: boolean
  /** 当前源文件的可转换目标（未选源文件时为空） */
  targets: string[]
  /** 可作为目标的格式 */
  writableFormats: FileeFormatEntry[]
  /** 按源文件加载格式与目标 */
  load: (sources?: string[]) => Promise<void>
}

// info 格式 Hook
export function useFileeFormats(): FileeFormatsController {
  const [formats, setFormats] = useState<FileeFormatEntry[]>([])
  const [source, setSource] = useState<'cli' | 'builtin' | null>(null)
  const [loading, setLoading] = useState(false)
  const [targets, setTargets] = useState<string[]>([])
  const [, formatsRequest] = useFileeFormatsRequest()

  // info 按源文件加载
  const load = useCallback(
    async (sources?: string[]): Promise<void> => {
      setLoading(true)
      try {
        const result = await formatsRequest({ data: sources && sources.length > 0 ? { sources } : {} })
        const payload = result.data
        if (!payload) return
        setFormats(payload.formats)
        setSource(payload.source)
        setTargets(payload.targets ?? [])
      } finally {
        setLoading(false)
      }
    },
    [formatsRequest],
  )

  // info 可作为目标的格式（按分类稳定排序）
  const writableFormats = useMemo(
    () => formats.filter((item) => item.writable),
    [formats],
  )

  return { formats, source, loading, targets, writableFormats, load }
}
