import { resolveProcessorConfigByFeature } from '../inference/resolveProcessorConfig'
import { ocrCache } from './ocrCache'

/**
 * 主进程 OCR 图片转文本
 * 带缓存（30 分钟 TTL），用于聊天附件 OCR 流程
 * 对应 cherry-studio src/main/features/fileProcessing/ocrImageToText.ts
 */
export async function ocrImageToText(filePath: string): Promise<string> {
  if (!filePath) return ''

  // 1. 检查缓存
  const cached = ocrCache.get(filePath)
  if (cached !== null) {
    return cached
  }

  // 2. 解析配置并执行 OCR
  try {
    const config = await resolveProcessorConfigByFeature('image_to_text')
    const result = await config.handler.imageToText(filePath, config.overrides)
    const text = result.text.trim()

    // 3. 写入缓存
    if (text) {
      ocrCache.set(filePath, text)
    }

    return text
  } catch {
    return ''
  }
}

/**
 * 对多张图片并行执行 OCR
 */
export async function ocrImagesToText(filePaths: string[]): Promise<string> {
  const results = await Promise.allSettled(
    filePaths.map((fp) => ocrImageToText(fp)),
  )
  return results
    .map((r) => (r.status === 'fulfilled' && r.value ? `[图片 OCR: ${r.value}]` : ''))
    .filter(Boolean)
    .join('\n')
}