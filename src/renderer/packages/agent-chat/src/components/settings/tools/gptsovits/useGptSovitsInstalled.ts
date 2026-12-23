// info GPT-SoVITS 引擎安装状态
// info 供语音模型下拉判断是否允许选择 GPT-SoVITS

import { useCallback, useEffect, useRef, useState } from 'react'
import { useGptSovitsAction } from '../../../../apis/gptsovits'

/** GPT-SoVITS 安装状态 */
export interface GptSovitsInstalledState {
  /** 是否已安装（null 表示尚未查询或查询失败） */
  installed: boolean | null
  /** 重新查询安装状态 */
  refresh: () => Promise<void>
}

/** 判断动作结果是否带引擎信息 */
function readInstalled(data: unknown): boolean | null {
  if (!data || typeof data !== 'object' || !('engine' in data)) {
    return null
  }
  const engine = (data as { engine?: { installed?: unknown } }).engine
  return engine?.installed === true
}

/** 查询 GPT-SoVITS 引擎是否已安装 */
export function useGptSovitsInstalled(enabled = true): GptSovitsInstalledState {
  const [installed, setInstalled] = useState<boolean | null>(null)
  const [, requestAction] = useGptSovitsAction()
  const requestRef = useRef(requestAction)
  requestRef.current = requestAction
  const aliveRef = useRef(true)

  useEffect(() => {
    aliveRef.current = true
    return () => {
      aliveRef.current = false
    }
  }, [])

  /** 重新查询安装状态 */
  const refresh = useCallback(async (): Promise<void> => {
    try {
      const response = await requestRef.current({ data: { action: 'status' } })
      if (aliveRef.current) {
        setInstalled(readInstalled(response.data?.data))
      }
    } catch {
      if (aliveRef.current) {
        setInstalled(null)
      }
    }
  }, [])

  const refreshRef = useRef(refresh)
  refreshRef.current = refresh

  useEffect(() => {
    if (!enabled) {
      return
    }
    void refreshRef.current()
  }, [enabled])

  return { installed, refresh }
}
