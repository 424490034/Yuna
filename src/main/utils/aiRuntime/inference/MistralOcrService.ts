import { FileProcessorHandler, OcrResult, MarkdownResult } from './FileProcessorHandler'
import { FileProcessorFeature } from './FileProcessorHandler'

/**
 * Mistral OCR API 服务
 * 通过 Mistral AI API 进行 OCR 和文档解析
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
    _filePath: string,
    _options?: Record<string, unknown>,
  ): Promise<OcrResult> {
    // Mistral OCR 对于图片的支持通过 documentToMarkdown 实现
    // 此处作为占位，实际使用 documentToMarkdown 接口
    throw new Error('Mistral OCR image_to_text is not yet supported. Use document_to_markdown instead.')
  }

  async documentToMarkdown(
    filePath: string,
    options?: Record<string, unknown>,
  ): Promise<MarkdownResult> {
    const apiKey = options?.apiKey as string | undefined
    const modelId = (options?.modelId as string) || 'mistral-ocr-latest'

    if (!apiKey) {
      throw new Error('Mistral OCR requires API key')
    }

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
    })

    if (!response.ok) {
      throw new Error(`Mistral API error: ${response.status} ${response.statusText}`)
    }

    const data = await response.json()
    return { markdown: data.text ?? '' }
  }
}