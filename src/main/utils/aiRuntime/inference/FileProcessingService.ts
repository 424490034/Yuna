import { ocrInferenceService } from './OcrInferenceService'
import { tesseractService } from './TesseractService'
import { systemOcrService } from './SystemOcrService'
import { remotePaddleOcrService } from './RemotePaddleOcrService'
import { ocrModelPaths } from './ocrModelPaths'
import { AIFileProcessorStore } from '../../nodeServer/store/ai/fileProcessor'

// 新增导入
import { fileProcessorRegistry } from './FileProcessorRegistry'
import { FileProcessorHandler, FileProcessorFeature } from './FileProcessorHandler'
import { LocalPaddleOcrDocumentHandler } from './LocalPaddleOcrDocumentHandler'
import { OvOcrService } from './OvOcrService'
import { MineruService } from './MineruService'
import { OpenMineruService } from './OpenMineruService'
import { Doc2xService } from './Doc2xService'
import { MistralOcrService } from './MistralOcrService'

/**
 * 文件处理服务
 * 根据默认处理器将图片/PDF 文件分发到对应 OCR 引擎
 */
class FileProcessingService {
  constructor() {
    this.initializeProcessors()
  }

  /** 注册所有处理器到注册器 */
  private initializeProcessors(): void {
    fileProcessorRegistry.register(new LocalPaddleOcrDocumentHandler())
    fileProcessorRegistry.register(new OvOcrService())
    fileProcessorRegistry.register(new MineruService())
    fileProcessorRegistry.register(new OpenMineruService())
    fileProcessorRegistry.register(new Doc2xService())
    fileProcessorRegistry.register(new MistralOcrService())
  }

  // 处理图片文件
  async processImage(filePath: string): Promise<{ text: string }> {
    const processor = await this.resolveProcessor('image_to_text')
    return this.executeOcr(processor, filePath)
  }

  // 处理 PDF 文件
  async processPdf(filePath: string): Promise<{ text: string }> {
    // 使用 pdfjs-dist 提取页面图片 + OCR
    const pdfjs = await import('pdfjs-dist')
    const doc = await pdfjs.getDocument(filePath).promise
    const texts: string[] = []
    for (let i = 1; i <= doc.numPages; i++) {
      const page = await doc.getPage(i)
      const content = await page.getTextContent()
      const pageText = content.items.map((item) => {
        if ('str' in item) return item.str
        return ''
      }).join(' ')
      if (pageText.trim()) {
        texts.push(pageText)
      }
    }
    return { text: texts.join('\n') }
  }

  /** 文档转 Markdown */
  async documentToMarkdown(
    filePath: string,
    processorId?: string,
    options?: Record<string, unknown>,
  ): Promise<{ markdown: string }> {
    const feature: FileProcessorFeature = 'document_to_markdown'
    const processor = processorId
      ? fileProcessorRegistry.get(processorId)
      : fileProcessorRegistry.getAvailable(feature)[0]

    if (!processor) {
      throw new Error(`No available processor for ${feature}`)
    }

    const result = await processor.documentToMarkdown(filePath, options)
    return { markdown: result.markdown }
  }

  /** 获取指定能力的所有可用处理器列表 */
  getAvailableProcessors(feature: FileProcessorFeature): FileProcessorHandler[] {
    return fileProcessorRegistry.getAvailable(feature)
  }

  // 解析处理器配置
  private async resolveProcessor(feature: string): Promise<{ id: string; config: Record<string, unknown> }> {
    const defaultProcessor = await AIFileProcessorStore.getDefaultProcessor(feature)
    if (defaultProcessor) {
      return {
        id: defaultProcessor.processorId,
        config: JSON.parse(defaultProcessor.configJson || '{}'),
      }
    }
    // 默认使用 system OCR（macOS/Windows）或 tesseract（Linux）
    if (process.platform === 'linux') {
      return { id: 'tesseract', config: { langs: 'eng' } }
    }
    return { id: 'system', config: {} }
  }

  // 执行 OCR
  private async executeOcr(
    processor: { id: string; config: Record<string, unknown> },
    filePath: string,
  ): Promise<{ text: string }> {
    switch (processor.id) {
      case 'local-paddleocr': {
        const paths = ocrModelPaths()
        const text = await ocrInferenceService.recognize(paths, filePath)
        return { text }
      }
      case 'tesseract': {
        const langs = (processor.config.langs as string) ?? 'eng'
        return tesseractService.recognize(filePath, langs)
      }
      case 'system': {
        return systemOcrService.recognize(filePath)
      }
      case 'paddleocr': {
        return remotePaddleOcrService.recognize(filePath, processor.config as { token?: string; host?: string })
      }
      default:
        throw new Error(`Unknown OCR processor: ${processor.id}`)
    }
  }
}

export const fileProcessingService = new FileProcessingService()