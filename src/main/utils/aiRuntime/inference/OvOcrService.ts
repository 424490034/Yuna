import { FileProcessorHandler, OcrResult, MarkdownResult, ProgressCallback } from './FileProcessorHandler'
import { FileProcessorFeature } from './FileProcessorHandler'

/**
 * OpenVINO OCR 服务
 * 基于 OpenVINO 的本地 OCR 推理引擎
 * 注意：OCR 推理能力尚未接入（imageToText 会抛错），故 isAvailable 恒返回 false，不向用户声明可用
 */
export class OvOcrService implements FileProcessorHandler {
  readonly id = 'ovocr'
  readonly supportedFeatures: FileProcessorFeature[] = []

  // info 推理能力未接入，恒不可用（避免用户选择后必然报错）
  isAvailable(): boolean {
    return false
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
    _signal?: AbortSignal,
    _onProgress?: ProgressCallback,
  ): Promise<MarkdownResult> {
    // OpenVINO 文档解析尚未集成，需配置 OpenVINO 运行时
    throw new Error('OpenVINO document parsing is not yet configured. Please ensure OpenVINO runtime is installed.')
  }
}