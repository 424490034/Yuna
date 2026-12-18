import { FileProcessorHandler, OcrResult, MarkdownResult, ProgressCallback } from './FileProcessorHandler'
import { FileProcessorFeature } from './FileProcessorHandler'

/**
 * 本地 PaddleOCR 文档处理器
 * 仅支持图片文字识别（image_to_text），不支持文档转 Markdown
 */
export class LocalPaddleOcrDocumentHandler implements FileProcessorHandler {
  readonly id = 'local-paddleocr'
  readonly supportedFeatures: FileProcessorFeature[] = [
    'image_to_text',
  ]

  isAvailable(): boolean {
    // Windows 和 Linux 可用，macOS Intel 不支持
    return process.platform === 'win32' || process.platform === 'linux'
  }

  async imageToText(
    filePath: string,
    _options?: Record<string, unknown>,
    signal?: AbortSignal,
  ): Promise<OcrResult> {
    const { ocrInferenceService } = await import('./OcrInferenceService')
    const { ocrModelPaths } = await import('./ocrModelPaths')
    const paths = ocrModelPaths()
    const result = await ocrInferenceService.recognizeLayout(paths, filePath, signal)
    return { text: result.text, lines: result.lines }
  }

  async documentToMarkdown(
    _filePath: string,
    _options?: Record<string, unknown>,
    _signal?: AbortSignal,
    _onProgress?: ProgressCallback,
  ): Promise<MarkdownResult> {
    throw new Error('Local PaddleOCR does not support document_to_markdown')
  }
}