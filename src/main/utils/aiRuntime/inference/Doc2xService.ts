import { FileProcessorHandler, MarkdownResult, ProgressCallback } from './FileProcessorHandler'
import { FileProcessorFeature } from './FileProcessorHandler'

/**
 * Doc2X 文档解析服务
 * 通过 API 调用 Doc2X 文档解析服务（异步轮询模式）
 * 对应 cherry-studio remote-poll 模式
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
    signal?: AbortSignal,
    onProgress?: ProgressCallback,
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

    // 1. 上传文件并获取任务 ID
    const formData = new FormData()
    const blob = new Blob([fileBuffer])
    formData.append('file', blob, fileName)

    const uploadResponse = await fetch(`${apiHost}/v1/parse`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
      },
      body: formData,
      signal,
    })

    if (!uploadResponse.ok) {
      throw new Error(`Doc2X upload error: ${uploadResponse.status} ${uploadResponse.statusText}`)
    }

    const uploadData = await uploadResponse.json()
    const taskId = uploadData.task_id || uploadData.id
    if (!taskId) {
      throw new Error('Doc2X did not return a task ID')
    }

    // 2. 轮询结果（最多 120 秒，2 秒间隔）
    const maxPollTime = 120_000
    const pollInterval = 2000
    const startTime = Date.now()

    while (Date.now() - startTime < maxPollTime) {
      // 检查是否被取消
      if (signal?.aborted) {
        throw new DOMException('Aborted', 'AbortError')
      }

      await new Promise((resolve) => setTimeout(resolve, pollInterval))

      const pollResponse = await fetch(`${apiHost}/v1/parse/result/${taskId}`, {
        headers: { Authorization: `Bearer ${apiKey}` },
        signal,
      })

      if (!pollResponse.ok) {
        throw new Error(`Doc2X poll error: ${pollResponse.status} ${pollResponse.statusText}`)
      }

      const pollData = await pollResponse.json()

      // 检查任务状态
      if (pollData.status === 'completed' || pollData.status === 'done') {
        onProgress?.(100)
        return { markdown: pollData.result?.markdown ?? pollData.data?.markdown ?? '' }
      }

      if (pollData.status === 'failed' || pollData.status === 'error') {
        throw new Error(`Doc2X processing failed: ${pollData.error || pollData.message || 'unknown error'}`)
      }

      // status === 'processing' || 'pending' → 继续轮询
      onProgress?.(Math.min(90, 10 + Math.round((Date.now() - startTime) / maxPollTime * 80)))
    }

    throw new Error('Doc2X processing timed out after 120 seconds')
  }
}