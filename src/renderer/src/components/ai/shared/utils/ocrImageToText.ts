// info OCR 图片文字识别工具函数
// info 封装 nodeServer OcrProcess 接口调用，将图片文件路径转换为文字
// info 参考 cherry-studio renderer/utils/ocr.ts 的类型守卫模式
// info 参考 cherry-studio renderer/components/composer/variants/shared/useComposerFileCapabilities.ts 的图片回退逻辑

import { NodeIPCServerUrl } from '../../../../consts/request'

/** OCR 识别结果 */
export interface OcrResult {
  text: string
}

// 图片扩展名集合
const IMAGE_EXTENSIONS = new Set(['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp', 'tiff', 'tif', 'avif', 'ico'])

/**
 * 判断文件路径是否为图片
 */
export function isImageFilePath(path: string): boolean {
  const ext = path.split('.').pop()?.toLowerCase() || ''
  return IMAGE_EXTENSIONS.has(ext)
}

/**
 * 对单张图片执行 OCR 文字识别
 * @param filePath 图片文件绝对路径
 * @param signal 可选的 AbortSignal
 * @returns 识别到的文字（失败时返回空字符串）
 */
export async function ocrImageToText(
  filePath: string,
  signal?: AbortSignal,
): Promise<string> {
  if (!filePath) return ''
  if (!isImageFilePath(filePath)) return ''

  try {
    const response = await fetch(NodeIPCServerUrl.OcrProcessChat, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ data: { filePath } }),
      signal,
    })
    if (!response.ok) return ''
    const body = await response.json()
    return (body.data?.text ?? '').trim()
  } catch {
    return ''
  }
}

/**
 * 对多张图片并行执行 OCR
 * @param filePaths 图片文件路径数组
 * @param signal 可选的 AbortSignal
 * @returns 所有识别文字的拼接（每张图片一行）
 */
export async function ocrImagesToText(
  filePaths: string[],
  signal?: AbortSignal,
): Promise<string> {
  const results = await Promise.allSettled(
    filePaths.map((fp) => ocrImageToText(fp, signal)),
  )
  return results
    .map((r, _i) => (r.status === 'fulfilled' && r.value ? `[图片 OCR: ${r.value}]` : ''))
    .filter(Boolean)
    .join('\n')
}
