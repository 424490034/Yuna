// info useFileOcr — 文件 OCR Hook
// info 参考 cherry-studio renderer/components/composer/variants/shared/useComposerFileCapabilities.ts 的图片回退逻辑
// info 封装 OCR 预处理逻辑，供 AI 对话场景中对图片附件进行文字提取

import { useCallback, useRef } from 'react'
import { ocrImagesToText } from '../utils/ocrImageToText'
import type { FileUIPart } from '../Messages/Inputbar/types'

// 图片扩展名集合
const IMAGE_EXTENSIONS = new Set(['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp', 'tiff', 'tif', 'avif', 'ico'])

/**
 * 判断是否为图片文件
 */
function isImageFile(file: FileUIPart): boolean {
  const name = file.name || file.uid?.toString() || ''
  const ext = name.split('.').pop()?.toLowerCase() || ''
  return IMAGE_EXTENSIONS.has(ext)
}

/**
 * 文件 OCR Hook
 * 提供对图片附件列表执行 OCR 的能力，返回提取的文字
 */
export function useFileOcr() {
  const abortRef = useRef<AbortController | null>(null)

  /**
   * 对图片文件列表进行 OCR 预处理
   * @param files 附件文件列表
   * @returns OCR 提取的文本摘要（为空时返回空字符串）
   */
  const processOcr = useCallback(
    async (files: FileUIPart[]): Promise<string> => {
      if (!files || files.length === 0) return ''

      const imageFiles = files.filter(isImageFile)
      if (imageFiles.length === 0) return ''

      // 取消任何正在进行的 OCR
      abortRef.current?.abort()
      const abortController = new AbortController()
      abortRef.current = abortController

      try {
        const filePaths = imageFiles.map((f) => f.path || f.name || '').filter(Boolean)
        if (filePaths.length === 0) return ''
        return await ocrImagesToText(filePaths, abortController.signal)
      } catch {
        return ''
      }
    },
    [],
  )

  return { processOcr }
}
