/** OCR 处理结果 */
export interface OcrResult {
  text: string
  confidence?: number
  /** OCR 文本行与像素框（引擎支持时提供） */
  lines?: import('./inferenceProtocol').OcrTextLine[]
}

/** Markdown 转换结果 */
export interface MarkdownResult {
  markdown: string
  metadata?: Record<string, unknown>
}

/** 处理器能力类型 */
export type FileProcessorFeature = 'image_to_text' | 'document_to_markdown'

/** 进度回调 */
export type ProgressCallback = (progress: number) => void

/** 处理器统一接口 */
export interface FileProcessorHandler {
  /** 处理器唯一标识 */
  readonly id: string
  /** 支持的能力列表 */
  readonly supportedFeatures: FileProcessorFeature[]
  /** 检查当前平台是否可用 */
  isAvailable(): boolean
  /** 图片转文本（OCR） */
  imageToText(
    filePath: string,
    options?: Record<string, unknown>,
    signal?: AbortSignal,
    onProgress?: ProgressCallback,
  ): Promise<OcrResult>
  /** 文档转 Markdown */
  documentToMarkdown(
    filePath: string,
    options?: Record<string, unknown>,
    signal?: AbortSignal,
    onProgress?: ProgressCallback,
  ): Promise<MarkdownResult>
}