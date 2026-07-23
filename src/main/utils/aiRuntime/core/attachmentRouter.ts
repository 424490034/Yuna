import { FileProcessorRegistry } from '../inference/FileProcessorRegistry'
import {
  AttachmentRoutingResult,
  ModelCapabilities,
  isImageType,
  isPdfType,
  isDocumentType,
  isNativeSupported,
} from './attachmentRouterTypes'
import type { UserContent } from 'ai'

/** 默认 OCR/文档解析超时时间（毫秒） */
export const DEFAULT_PROCESSOR_TIMEOUT = 60_000 // 60s

/**
 * 附件路由流程
 * 根据文件类型、模型能力和可用处理器，决定如何路由附件
 * 支持 AbortSignal 取消和超时机制
 */
export async function routeAttachment(
  filePath: string,
  mediaType: string,
  modelCapabilities: ModelCapabilities,
  processorRegistry: FileProcessorRegistry,
  signal?: AbortSignal,
  timeoutMs: number = DEFAULT_PROCESSOR_TIMEOUT,
): Promise<AttachmentRoutingResult> {
  // 检查是否已取消
  if (signal?.aborted) {
    return {
      type: 'unsupported',
      error: 'Routing cancelled',
    }
  }

  // 1. 检查模型是否原生支持（使用细粒度判断）
  const nativeSupported = isNativeSupported(mediaType, modelCapabilities)
  if (nativeSupported) {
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
        const result = await withTimeout(
          ocrProcessors[0].imageToText(filePath),
          timeoutMs,
          signal,
        )
        return {
          type: 'ocr_text',
          content: result.text,
          processorId: ocrProcessors[0].id,
        }
      } catch (err) {
        // 取消信号导致的错误不视为处理失败
        if (signal?.aborted || isAbortError(err)) {
          return {
            type: 'unsupported',
            error: 'Routing cancelled',
          }
        }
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
        const result = await withTimeout(
          docProcessors[0].documentToMarkdown(filePath),
          timeoutMs,
          signal,
        )
        return {
          type: 'markdown',
          content: result.markdown,
          processorId: docProcessors[0].id,
        }
      } catch (err) {
        if (signal?.aborted || isAbortError(err)) {
          return {
            type: 'unsupported',
            error: 'Routing cancelled',
          }
        }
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

/**
 * 包装 Promise 支持超时和 AbortSignal
 * 任一条件触发即 reject
 */
function withTimeout<T>(
  promise: Promise<T>,
  timeoutMs: number,
  signal?: AbortSignal,
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const controller = new AbortController()
    let settled = false

    // 超时定时器
    const timeoutId = setTimeout(() => {
      if (settled) return
      settled = true
      controller.abort()
      reject(new Error(`Processor timed out after ${timeoutMs}ms`))
    }, timeoutMs)

    // 外部取消信号
    const onAbort = () => {
      if (settled) return
      settled = true
      clearTimeout(timeoutId)
      controller.abort()
      reject(signal?.reason ?? new Error('Routing cancelled'))
    }
    if (signal?.aborted) {
      onAbort()
      return
    }
    signal?.addEventListener('abort', onAbort, { once: true })

    // 原始 Promise
    promise
      .then((result) => {
        if (settled) return
        settled = true
        clearTimeout(timeoutId)
        signal?.removeEventListener('abort', onAbort)
        resolve(result)
      })
      .catch((err) => {
        if (settled) return
        settled = true
        clearTimeout(timeoutId)
        signal?.removeEventListener('abort', onAbort)
        reject(err)
      })
  })
}

/** 判断错误是否为 AbortError */
function isAbortError(err: unknown): boolean {
  if (err instanceof DOMException && err.name === 'AbortError') return true
  if (err instanceof Error && err.message === 'download cancelled') return true
  return false
}

// --- read_file 集成 ---

/** 文件附件引用，用于 read_file 工具的 allow-list */
export interface FileAttachmentRef {
  /** 唯一模型端 handle（已去重） */
  handle: string
  /** 文件原始路径 */
  filePath: string
  /** 显示名称 */
  displayName: string
}

/**
 * 从用户消息中收集所有文件附件，生成唯一 handle 的 allow-list
 * 供 read_file 工具解析使用
 *
 * @param content 用户消息内容（数组格式）
 * @returns 文件附件引用列表，每个 handle 唯一
 */
export function collectFileAttachments(content: UserContent): FileAttachmentRef[] {
  if (typeof content === 'string') return []

  const refs: FileAttachmentRef[] = []
  const used = new Set<string>()

  for (const part of content) {
    if (part.type === 'text') continue

    const filePart = part as { image?: string; data?: string; mediaType?: string }
    const filePath = filePart.image || filePart.data
    if (
      !filePath ||
      filePath.startsWith('data:') ||
      filePath.startsWith('http://') ||
      filePath.startsWith('https://')
    ) {
      continue
    }

    const displayName = filePath.split(/[/\\]/).pop() || 'file'
    // 生成唯一 handle（去重）
    let handle = displayName
    let counter = 2
    while (used.has(handle)) {
      handle = `${displayName} (${counter})`
      counter++
    }
    used.add(handle)

    refs.push({ handle, filePath, displayName })
  }

  return refs
}