import { FileProcessorHandler, OcrResult, MarkdownResult, ProgressCallback } from './FileProcessorHandler'
import { FileProcessorFeature } from './FileProcessorHandler'

/**
 * Open MinerU 文档解析服务
 * MinerU 开源版，轻量文档解析
 */
export class OpenMineruService implements FileProcessorHandler {
  readonly id = 'open-mineru'
  readonly supportedFeatures: FileProcessorFeature[] = ['document_to_markdown']

  isAvailable(): boolean {
    return true
  }

  async imageToText(
    _filePath: string,
    _options?: Record<string, unknown>,
    _signal?: AbortSignal,
    _onProgress?: ProgressCallback,
  ): Promise<OcrResult> {
    throw new Error('Open MinerU does not support image_to_text')
  }

  async documentToMarkdown(
    filePath: string,
    _options?: Record<string, unknown>,
  ): Promise<MarkdownResult> {
    const { execFile } = await import('node:child_process')
    const { promisify } = await import('node:util')
    const execFileAsync = promisify(execFile)

    const { stdout } = await execFileAsync('open-mineru', [filePath], {
      maxBuffer: 50 * 1024 * 1024,
    })

    return { markdown: stdout }
  }
}