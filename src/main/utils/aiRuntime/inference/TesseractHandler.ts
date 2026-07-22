import { FileProcessorHandler, OcrResult, MarkdownResult, FileProcessorFeature, ProgressCallback } from './FileProcessorHandler'
import { tesseractService } from './TesseractService'

/**
 * Tesseract OCR 处理器
 * 在独立 Worker 中运行 tesseract.js 进行图片文字识别
 */
export class TesseractHandler implements FileProcessorHandler {
  readonly id = 'tesseract'
  readonly supportedFeatures: FileProcessorFeature[] = ['image_to_text']

  isAvailable(): boolean {
    return true
  }

  async imageToText(filePath: string, options?: Record<string, unknown>, _signal?: AbortSignal, _onProgress?: ProgressCallback): Promise<OcrResult> {
    const langs = (options?.langs as string) || 'eng'
    const result = await tesseractService.recognize(filePath, langs)
    return { text: result.text }
  }

  async documentToMarkdown(_filePath: string, _options?: Record<string, unknown>, _signal?: AbortSignal, _onProgress?: ProgressCallback): Promise<MarkdownResult> {
    throw new Error('Tesseract does not support document_to_markdown')
  }
}