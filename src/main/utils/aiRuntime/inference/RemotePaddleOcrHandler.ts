import { FileProcessorHandler, OcrResult, MarkdownResult, FileProcessorFeature, ProgressCallback } from './FileProcessorHandler'
import { remotePaddleOcrService } from './RemotePaddleOcrService'

/**
 * 远程 PaddleOCR 处理器
 * 通过 @paddleocr/api-sdk 调用远程 PaddleOCR 服务
 */
export class RemotePaddleOcrHandler implements FileProcessorHandler {
  readonly id = 'paddleocr'
  readonly supportedFeatures: FileProcessorFeature[] = ['image_to_text']

  isAvailable(): boolean {
    return true
  }

  async imageToText(filePath: string, options?: Record<string, unknown>): Promise<OcrResult> {
    const config = {
      token: options?.apiKey as string | undefined,
      host: options?.apiHost as string | undefined,
    }
    const result = await remotePaddleOcrService.recognize(filePath, config)
    return { text: result.text }
  }

  async documentToMarkdown(_filePath: string, _options?: Record<string, unknown>, _signal?: AbortSignal, _onProgress?: ProgressCallback): Promise<MarkdownResult> {
    throw new Error('Remote PaddleOCR does not support document_to_markdown')
  }
}