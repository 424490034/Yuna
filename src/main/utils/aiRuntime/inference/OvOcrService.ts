import { FileProcessorHandler, OcrResult, MarkdownResult } from './FileProcessorHandler'
import { FileProcessorFeature } from './FileProcessorHandler'

/**
 * OpenVINO OCR 服务
 * 基于 OpenVINO 的本地 OCR 推理引擎
 */
export class OvOcrService implements FileProcessorHandler {
  readonly id = 'ovocr'
  readonly supportedFeatures: FileProcessorFeature[] = [
    'image_to_text',
    'document_to_markdown',
  ]

  isAvailable(): boolean {
    return process.platform === 'win32' || process.platform === 'linux'
  }

  async imageToText(
    filePath: string,
    _options?: Record<string, unknown>,
  ): Promise<OcrResult> {
    const { InferenceWorkerPool } = await import('./inferenceWorkerSource')
    const result = await InferenceWorkerPool.exec('ovocr:imageToText', { filePath })
    return { text: result.text, confidence: result.confidence }
  }

  async documentToMarkdown(
    filePath: string,
    _options?: Record<string, unknown>,
  ): Promise<MarkdownResult> {
    const { InferenceWorkerPool } = await import('./inferenceWorkerSource')
    const result = await InferenceWorkerPool.exec('ovocr:documentToMarkdown', { filePath })
    return { markdown: result.markdown }
  }
}