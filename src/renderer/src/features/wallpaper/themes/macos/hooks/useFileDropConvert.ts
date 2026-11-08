// info 桌面拖入转换状态
// info 解析拖入条目、判定 CLI 就绪、加载格式网格并提交转换

import { useCallback, useRef, useState } from 'react'
import { message } from 'antd'
import { useFileeCliStatus, useFileeConvert, useFileeFormats } from '../../../../../apis/filee'
import { pickMenuFormats } from '../utils/fileDropConvertModel'
import type { FileeFormatEntry } from '../../../../../../../shared/types/filee'

// info 拖入条目
export interface FileDropEntry {
  /** 文件对象 */
  file: File
  /** 绝对路径 */
  path: string
  /** 文件名 */
  name: string
}

// info 菜单状态
export interface FileDropMenuState {
  /** 是否打开 */
  open: boolean
  /** 光标横坐标 */
  x: number
  /** 光标纵坐标 */
  y: number
  /** 拖入条目 */
  entries: FileDropEntry[]
  /** 可选格式 */
  formats: FileeFormatEntry[]
  /** 是否回退全量格式 */
  fallbackAll: boolean
  /** 需要安装可选引擎后才能使用的格式 id */
  engineRequired: string[]
  /** 格式是否加载中 */
  loading: boolean
  /** CLI 是否就绪 */
  cliReady: boolean
  /** 正在转换的格式 id */
  converting: string | null
}

// info 控制器
export interface FileDropConvertController {
  /** 菜单状态 */
  menu: FileDropMenuState
  /** 打开菜单并加载格式 */
  openForDrop: (entries: FileDropEntry[], position: { x: number; y: number }) => void
  /** 选择格式并转换 */
  selectFormat: (formatId: string) => Promise<void>
  /** 打开原文件（复用桌面打开逻辑） */
  handleOpen: () => void
  /** 关闭菜单 */
  close: () => void
}

// info 初始菜单状态
const INITIAL_MENU: FileDropMenuState = {
  open: false,
  x: 0,
  y: 0,
  entries: [],
  formats: [],
  fallbackAll: false,
  engineRequired: [],
  loading: false,
  cliReady: true,
  converting: null,
}

// info 桌面拖入转换 Hook
export function useFileDropConvert(
  onOpen: (entries: FileDropEntry[]) => Promise<void> | void,
): FileDropConvertController {
  const [menu, setMenu] = useState<FileDropMenuState>(INITIAL_MENU)
  const [, statusRequest] = useFileeCliStatus()
  const [, formatsRequest] = useFileeFormats()
  const [, convertRequest] = useFileeConvert()
  // info 请求序号：关闭或新拖入后旧请求结果丢弃
  const requestSeqRef = useRef(0)

  // info 打开菜单并加载格式
  const openForDrop = useCallback(
    (entries: FileDropEntry[], position: { x: number; y: number }): void => {
      if (entries.length === 0) return
      const seq = requestSeqRef.current + 1
      requestSeqRef.current = seq
      setMenu({
        ...INITIAL_MENU,
        open: true,
        x: position.x,
        y: position.y,
        entries,
        loading: true,
      })
      const load = async (): Promise<void> => {
        try {
          const statusResult = await statusRequest({ data: {} })
          const cliReady = statusResult?.data?.status === 'ready'
          if (requestSeqRef.current !== seq) return
          if (!cliReady) {
            setMenu((prev) => ({ ...prev, loading: false, cliReady: false }))
            return
          }
          const sources = entries.map((entry) => entry.path)
          const formatsResult = await formatsRequest({ data: { sources } })
          if (requestSeqRef.current !== seq) return
          const payload = formatsResult?.data
          const picked = pickMenuFormats(
            payload?.formats ?? [],
            payload?.targets,
            payload?.withEngines,
          )
          setMenu((prev) => ({
            ...prev,
            loading: false,
            cliReady: true,
            formats: picked.items,
            fallbackAll: picked.fallbackAll,
            engineRequired: picked.engineRequired,
          }))
        } catch {
          if (requestSeqRef.current !== seq) return
          setMenu((prev) => ({ ...prev, loading: false }))
          message.error('加载转换格式失败')
        }
      }
      void load()
    },
    [formatsRequest, statusRequest],
  )

  // info 选择格式并转换（源旁输出）
  const selectFormat = useCallback(
    async (formatId: string): Promise<void> => {
      const entries = menu.entries
      if (entries.length === 0) return
      // info 转换进行中禁止重复提交
      if (menu.converting) return
      // info 需要可选引擎的格式禁止提交
      if (menu.engineRequired.includes(formatId)) {
        message.warning('需要安装对应的转换引擎后可用')
        return
      }
      // info 记录请求序号：关闭或重新拖入后旧请求不再改动新菜单
      const seq = requestSeqRef.current
      setMenu((prev) => ({ ...prev, converting: formatId }))
      try {
        await convertRequest({
          data: { sources: entries.map((entry) => entry.path), target: formatId },
        })
        message.success(`已提交转换：${formatId.toUpperCase()}`)
        if (requestSeqRef.current !== seq) return
        setMenu(INITIAL_MENU)
      } catch {
        message.error('提交转换失败')
      } finally {
        if (requestSeqRef.current === seq) {
          setMenu((prev) => ({ ...prev, converting: null }))
        }
      }
    },
    [convertRequest, menu.converting, menu.engineRequired, menu.entries],
  )

  // info 关闭菜单
  const close = useCallback((): void => {
    requestSeqRef.current += 1
    setMenu(INITIAL_MENU)
  }, [])

  // info 打开原文件（复用桌面打开逻辑）
  const handleOpen = useCallback((): void => {
    const entries = menu.entries
    setMenu(INITIAL_MENU)
    void onOpen(entries)
  }, [menu.entries, onOpen])

  return { menu, openForDrop, selectFormat, handleOpen, close }
}
