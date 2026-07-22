import { FileProcessorHandler, OcrResult, MarkdownResult, FileProcessorFeature, ProgressCallback } from './FileProcessorHandler'
import { systemOcrService } from './SystemOcrService'

/**
 * 系统默认 OCR 处理器
 * 通过 @napi-rs/system-ocr 调用操作系统内置 OCR
 * macOS：Vision API，Windows：WinRT OCR，Linux：不支持
 */
export class SystemOcrHandler implements FileProcessorHandler {
  readonly id = 'system'
  readonly supportedFeatures: FileProcessorFeature[] = ['image_to_text']

  isAvailable(): boolean {
    return process.platform === 'win32' || process.platform === 'darwin'
  }

  async imageToText(filePath: string, _options?: Record<string, unknown>, _signal?: AbortSignal, _onProgress?: ProgressCallback): Promise<OcrResult> {
    const result = await systemOcrService.recognize(filePath)
    return { text: result.text }
  }

  async documentToMarkdown(_filePath: string, _options?: Record<string, unknown>): Promise<MarkdownResult> {
    throw new Error('System OCR does not support document_to_markdown')
  }
}