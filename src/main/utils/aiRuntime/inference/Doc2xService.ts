import { FileProcessorHandler, MarkdownResult } from './FileProcessorHandler'
import { FileProcessorFeature } from './FileProcessorHandler'

/**
 * Doc2X 文档解析服务
 * 通过 API 调用 Doc2X 文档解析服务
 */
export class Doc2xService implements FileProcessorHandler {
  readonly id = 'doc2x'
  readonly supportedFeatures: FileProcessorFeature[] = ['document_to_markdown']

  isAvailable(): boolean {
    return true // 远程服务，全平台可用
  }

  async imageToText(): Promise<never> {
    throw new Error('Doc2X does not support image_to_text')
  }

  async documentToMarkdown(
    filePath: string,
    options?: Record<string, unknown>,
  ): Promise<MarkdownResult> {
    const apiKey = options?.apiKey as string | undefined
    const apiHost = (options?.apiHost as string) || 'https://api.doc2x.com'

    if (!apiKey) {
      throw new Error('Doc2X requires API key')
    }

    // 读取文件内容
    const fs = await import('node:fs/promises')
    const path = await import('node:path')
    const fileBuffer = await fs.readFile(filePath)
    const fileName = path.basename(filePath)

    // 上传文件并获取结果
    const formData = new FormData()
    const blob = new Blob([fileBuffer])
    formData.append('file', blob, fileName)

    const response = await fetch(`${apiHost}/v1/parse`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
      },
      body: formData,
    })

    if (!response.ok) {
      throw new Error(`Doc2X API error: ${response.status} ${response.statusText}`)
    }

    const data = await response.json()
    return { markdown: data.result?.markdown ?? '' }
  }
}