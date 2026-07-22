import { FileProcessorRegistry } from '../inference/FileProcessorRegistry'
import {
  AttachmentRoutingResult,
  ModelCapabilities,
  isImageType,
  isPdfType,
  isDocumentType,
} from './attachmentRouterTypes'

/**
 * 附件路由流程
 * 根据文件类型、模型能力和可用处理器，决定如何路由附件
 */
export async function routeAttachment(
  filePath: string,
  mediaType: string,
  modelCapabilities: ModelCapabilities,
  processorRegistry: FileProcessorRegistry,
): Promise<AttachmentRoutingResult> {
  // 1. 检查模型是否原生支持
  if (isImageType(mediaType) && modelCapabilities.supportsImages) {
    return {
      type: 'native',
      mediaType,
      processorId: undefined,
    }
  }

  if (isPdfType(mediaType) && modelCapabilities.supportsFiles) {
    return {
      type: 'native',
      mediaType,
      processorId: undefined,
    }
  }

  // 2. 图片类型 → 尝试 OCR
  if (isImageType(mediaType)) {
    const ocrProcessors = processorRegistry.getAvailable('image_to_text')
    if (ocrProcessors.length > 0) {
      try {
        const result = await ocrProcessors[0].imageToText(filePath)
        return {
          type: 'ocr_text',
          content: result.text,
          processorId: ocrProcessors[0].id,
        }
      } catch (err) {
        return {
          type: 'unsupported',
          error: `OCR failed: ${err instanceof Error ? err.message : String(err)}`,
        }
      }
    }
  }

  // 3. PDF/文档类型 → 尝试文档解析
  if (isPdfType(mediaType) || isDocumentType(mediaType)) {
    const docProcessors = processorRegistry.getAvailable('document_to_markdown')
    if (docProcessors.length > 0) {
      try {
        const result = await docProcessors[0].documentToMarkdown(filePath)
        return {
          type: 'markdown',
          content: result.markdown,
          processorId: docProcessors[0].id,
        }
      } catch (err) {
        return {
          type: 'unsupported',
          error: `Document parsing failed: ${err instanceof Error ? err.message : String(err)}`,
        }
      }
    }
  }

  // 4. 无可用处理器
  return {
    type: 'unsupported',
    error: `No available processor for media type: ${mediaType}`,
  }
}

/** OCR 结果的最大字符数 */
export const DEFAULT_MAX_OCR_CHARS = 16 * 1024 // 16KB

/**
 * 截断长文本并添加 read_file 提示
 */
export function truncateOcrResult(text: string, filePath: string, maxChars: number = DEFAULT_MAX_OCR_CHARS): string {
  if (text.length <= maxChars) return text
  return (
    text.slice(0, maxChars) +
    `\n\n[内容已截断，完整内容请使用 read_file 工具读取：${filePath}]`
  )
}