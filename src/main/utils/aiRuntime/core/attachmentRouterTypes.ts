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

/** 模型原生文件支持能力（细粒度） */
export interface NativeFileSupport {
  /** 是否支持图片输入 */
  images: boolean
  /** 是否支持 PDF 输入 */
  pdf: boolean
  /** 是否支持音频输入 */
  audio: boolean
  /** 是否支持视频输入 */
  video: boolean
  /** 是否支持文档文件（docx/txt/md） */
  documents: boolean
}

/** 模型多模态能力 */
export interface ModelCapabilities {
  /** 是否支持图片输入 */
  supportsImages: boolean
  /** 是否支持文件输入 */
  supportsFiles: boolean
  /** 细粒度原生文件支持能力 */
  nativeFileSupport?: NativeFileSupport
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

/** 音频 MIME 类型 */
const AUDIO_MIME_TYPES = [
  'audio/mpeg',
  'audio/mp3',
  'audio/wav',
  'audio/ogg',
  'audio/webm',
  'audio/flac',
  'audio/aac',
]

/** 视频 MIME 类型 */
const VIDEO_MIME_TYPES = [
  'video/mp4',
  'video/webm',
  'video/ogg',
  'video/quicktime',
  'video/x-msvideo',
  'video/x-matroska',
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

/** 判断是否为音频类型 */
export function isAudioType(mediaType: string): boolean {
  return AUDIO_MIME_TYPES.includes(mediaType.toLowerCase())
}

/** 判断是否为视频类型 */
export function isVideoType(mediaType: string): boolean {
  return VIDEO_MIME_TYPES.includes(mediaType.toLowerCase())
}

/** 判断是否为 PDF 类型 */
export function isPdfType(mediaType: string): boolean {
  return PDF_MIME_TYPES.includes(mediaType.toLowerCase())
}

/** 判断是否为文档类型 */
export function isDocumentType(mediaType: string): boolean {
  return DOCUMENT_MIME_TYPES.includes(mediaType.toLowerCase())
}

/**
 * 根据模型的细粒度能力判断媒体类型是否原生支持
 * 若未提供细粒度能力，使用旧版 supportsImages/supportsFiles 判断
 */
export function isNativeSupported(
  mediaType: string,
  capabilities: ModelCapabilities,
): boolean {
  const nfs = capabilities.nativeFileSupport
  if (!nfs) {
    // 降级到旧版判断
    if (isImageType(mediaType)) return capabilities.supportsImages
    if (isPdfType(mediaType)) return capabilities.supportsFiles
    return false
  }

  if (isImageType(mediaType)) return nfs.images
  if (isPdfType(mediaType)) return nfs.pdf
  if (isAudioType(mediaType)) return nfs.audio
  if (isVideoType(mediaType)) return nfs.video
  if (isDocumentType(mediaType)) return nfs.documents
  // 未知媒体类型，保守返回 false
  return false
}