// info Filee 原生文件/目录选择
// info 走 nodeServer 的窗口选择端点，避免渲染层直接依赖 Electron IPC

import { useCallback, useState } from 'react'
import { useYunaWindowPick } from '../../../../../apis/filee'

// info 文件选择选项
export interface FileePickFilesOptions {
  /** 对话框标题 */
  title: string
  /** 是否多选 */
  multi: boolean
  /** 文件类型过滤 */
  filters?: Array<{ name: string; extensions: string[] }>
}

// info 选择器控制器
export interface FileePickController {
  /** 是否正在打开选择器 */
  picking: boolean
  /** 选择文件，取消返回空数组 */
  pickFiles: (options: FileePickFilesOptions) => Promise<string[]>
  /** 选择目录，取消返回 null */
  pickDirectory: (title: string) => Promise<string | null>
}

// info Filee 选择器 Hook
export function useFileePick(): FileePickController {
  const [picking, setPicking] = useState(false)
  const [, pickRequest] = useYunaWindowPick()

  // info 选择文件
  const pickFiles = useCallback(
    async (options: FileePickFilesOptions): Promise<string[]> => {
      setPicking(true)
      try {
        const result = await pickRequest({
          data: {
            mode: 'open',
            kind: 'file',
            multi: options.multi,
            title: options.title,
            filters: options.filters,
          },
        })
        const payload = result.data
        if (!payload?.ok) return []
        return payload.paths ?? (payload.path ? [payload.path] : [])
      } finally {
        setPicking(false)
      }
    },
    [pickRequest],
  )

  // info 选择目录
  const pickDirectory = useCallback(
    async (title: string): Promise<string | null> => {
      setPicking(true)
      try {
        const result = await pickRequest({ data: { mode: 'open', kind: 'directory', title } })
        const payload = result.data
        if (!payload?.ok) return null
        return payload.path ?? null
      } finally {
        setPicking(false)
      }
    },
    [pickRequest],
  )

  return { picking, pickFiles, pickDirectory }
}
