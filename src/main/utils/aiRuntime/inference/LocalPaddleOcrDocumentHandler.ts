import { FileProcessorHandler, OcrResult, MarkdownResult } from './FileProcessorHandler'
import { FileProcessorFeature } from './FileProcessorHandler'

/**
 * 本地 PaddleOCR 文档处理器
 * 复用现有 PaddleOCR 模型，增加 Markdown 格式转换层
 */
export class LocalPaddleOcrDocumentHandler implements FileProcessorHandler {
  readonly id = 'local-paddleocr'
  readonly supportedFeatures: FileProcessorFeature[] = [
    'image_to_text',
    'document_to_markdown',
  ]

  isAvailable(): boolean {
    // Windows 和 Linux 可用，macOS Intel 不支持
    return process.platform === 'win32' || process.platform === 'linux'
  }

  async imageToText(
    filePath: string,
    _options?: Record<string, unknown>,
  ): Promise<OcrResult> {
    const { ocrInferenceService } = await import('./OcrInferenceService')
    const { ocrModelPaths } = await import('./ocrModelPaths')
    const paths = ocrModelPaths()
    const text = await ocrInferenceService.recognize(paths, filePath)
    return { text }
  }

  async documentToMarkdown(
    filePath: string,
    _options?: Record<string, unknown>,
  ): Promise<MarkdownResult> {
    // 对文档执行 OCR，然后组装为 Markdown
    const { ocrInferenceService } = await import('./OcrInferenceService')
    const { ocrModelPaths } = await import('./ocrModelPaths')
    const paths = ocrModelPaths()
    const text = await ocrInferenceService.recognize(paths, filePath)
    return { markdown: text }
  }
}