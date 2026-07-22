/** 附件路由结果类型 */
export type AttachmentResultType = 'native' | 'ocr_text' | 'markdown' | 'unsupported'

/** 附件路由结果 */
export interface AttachmentRoutingResult {
  type: AttachmentResultType
  content?: string
  mediaType?: string
  processorId?: string
  error?: string
}

/** 模型多模态能力 */
export interface ModelCapabilities {
  /** 是否支持图片输入 */
  supportsImages: boolean
  /** 是否支持文件输入 */
  supportsFiles: boolean
  /** 支持的媒体类型列表 */
  supportedMediaTypes?: string[]
}

/** 图片 MIME 类型 */
const IMAGE_MIME_TYPES = [
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/gif',
  'image/webp',
  'image/bmp',
  'image/tiff',
]

/** PDF MIME 类型 */
const PDF_MIME_TYPES = ['application/pdf']

/** 文档 MIME 类型 */
const DOCUMENT_MIME_TYPES = [
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'text/plain',
  'text/markdown',
]

/** 判断是否为图片类型 */
export function isImageType(mediaType: string): boolean {
  return IMAGE_MIME_TYPES.includes(mediaType.toLowerCase())
}

/** 判断是否为 PDF 类型 */
export function isPdfType(mediaType: string): boolean {
  return PDF_MIME_TYPES.includes(mediaType.toLowerCase())
}

/** 判断是否为文档类型 */
export function isDocumentType(mediaType: string): boolean {
  return DOCUMENT_MIME_TYPES.includes(mediaType.toLowerCase())
}