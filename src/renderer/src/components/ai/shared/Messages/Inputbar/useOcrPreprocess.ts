// info OCR 预处理 Hook
// info 在发送图片前自动进行 OCR 文字识别，提取的文字追加到用户消息中
// info 委托给 useFileOcr 实现

import { useCallback } from 'react'
import type { FileUIPart } from './types'
import { useFileOcr } from '../../hooks/useFileOcr'

/**
 * OCR 预处理 Hook
 * 返回 preprocessWithOcr 函数，用于在发送消息前对图片附件进行 OCR
 */
export function useOcrPreprocess() {
  const { processOcr } = useFileOcr()

  /**
   * 对图片文件列表进行 OCR 预处理
   * @param files 附件文件列表
   * @returns OCR 提取的文本摘要（为空时返回空字符串）
   */
  const preprocessWithOcr = useCallback(
    async (files: FileUIPart[]): Promise<string> => {
      return processOcr(files)
    },
    [processOcr],
  )

  return { preprocessWithOcr }
}
