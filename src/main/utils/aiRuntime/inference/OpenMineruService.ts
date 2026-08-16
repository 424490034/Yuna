import { FileProcessorHandler, OcrResult, MarkdownResult, ProgressCallback } from './FileProcessorHandler'
import { FileProcessorFeature } from './FileProcessorHandler'

/**
 * Open MinerU 文档解析服务
 * MinerU 开源版，轻量文档解析
 * 注意：原版语义为自托管 HTTP 服务（apiHost + apiKey），当前未接入服务端配置，
 * 故 isAvailable 恒返回 false，不向用户声明可用
 */
export class OpenMineruService implements FileProcessorHandler {
  readonly id = 'open-mineru'
  readonly supportedFeatures: FileProcessorFeature[] = ['document_to_markdown']

  // info 自托管服务未接入（需 apiHost + apiKey 配置与健康探测），恒不可用
  isAvailable(): boolean {
    return false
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
    _filePath: string,
    _options?: Record<string, unknown>,
  ): Promise<MarkdownResult> {
    throw new Error('Open MinerU self-hosted service is not yet configured')
  }
}
