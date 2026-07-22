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
    _filePath: string,
    _options?: Record<string, unknown>,
  ): Promise<OcrResult> {
    // OpenVINO OCR 尚未集成，需配置 OpenVINO 运行时
    throw new Error('OpenVINO OCR is not yet configured. Please ensure OpenVINO runtime is installed.')
  }

  async documentToMarkdown(
    _filePath: string,
    _options?: Record<string, unknown>,
  ): Promise<MarkdownResult> {
    // OpenVINO 文档解析尚未集成，需配置 OpenVINO 运行时
    throw new Error('OpenVINO document parsing is not yet configured. Please ensure OpenVINO runtime is installed.')
  }
}