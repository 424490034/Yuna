import { FileProcessorHandler, OcrResult, MarkdownResult, ProgressCallback } from './FileProcessorHandler'
import { FileProcessorFeature } from './FileProcessorHandler'

/**
 * Mistral OCR API 服务
 * 通过 Mistral AI API 进行 OCR 和文档解析
 * 支持 image_to_text 和 document_to_markdown 两种能力
 */
export class MistralOcrService implements FileProcessorHandler {
  readonly id = 'mistral'
  readonly supportedFeatures: FileProcessorFeature[] = [
    'image_to_text',
    'document_to_markdown',
  ]

  isAvailable(): boolean {
    return true // 远程服务，全平台可用
  }

  async imageToText(
    filePath: string,
    options?: Record<string, unknown>,
    signal?: AbortSignal,
    onProgress?: ProgressCallback,
  ): Promise<OcrResult> {
    const apiKey = options?.apiKey as string | undefined
    const modelId = (options?.modelId as string) || 'mistral-ocr-latest'

    if (!apiKey) {
      throw new Error('Mistral OCR requires API key')
    }

    onProgress?.(50)

    // 读取文件并 base64 编码
    const fs = await import('node:fs/promises')
    const fileBuffer = await fs.readFile(filePath)
    const base64Content = fileBuffer.toString('base64')

    // 调用 Mistral OCR API
    const response = await fetch('https://api.mistral.ai/v1/ocr', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: modelId,
        document: {
          type: 'image_url',
          image_url: `data:image/jpeg;base64,${base64Content}`,
        },
      }),
      signal,
    })

    if (!response.ok) {
      throw new Error(`Mistral API error: ${response.status} ${response.statusText}`)
    }

    const data = await response.json()
    onProgress?.(100)
    return { text: data.text ?? '' }
  }

  async documentToMarkdown(
    filePath: string,
    options?: Record<string, unknown>,
    signal?: AbortSignal,
    onProgress?: ProgressCallback,
  ): Promise<MarkdownResult> {
    const apiKey = options?.apiKey as string | undefined
    const modelId = (options?.modelId as string) || 'mistral-ocr-latest'

    if (!apiKey) {
      throw new Error('Mistral OCR requires API key')
    }

    onProgress?.(50)

    // 读取文件并 base64 编码
    const fs = await import('node:fs/promises')
    const fileBuffer = await fs.readFile(filePath)
    const base64Content = fileBuffer.toString('base64')

    // 调用 Mistral OCR API
    const response = await fetch('https://api.mistral.ai/v1/ocr', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: modelId,
        document: {
          type: 'image_url',
          image_url: `data:image/jpeg;base64,${base64Content}`,
        },
      }),
      signal,
    })

    if (!response.ok) {
      throw new Error(`Mistral API error: ${response.status} ${response.statusText}`)
    }

    const data = await response.json()
    onProgress?.(100)
    return { markdown: data.text ?? '' }
  }
}