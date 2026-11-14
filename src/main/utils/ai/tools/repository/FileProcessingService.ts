// info 文件处理编排服务：管理文件处理器注册和文件处理流程

import * as path from 'path';
import { aiLogger } from '../../../logger';
import {
  PdfProcessor,
  DocxProcessor,
  XlsxProcessor,
  CsvProcessor,
  TextProcessor,
  HtmlProcessor,
  JsonProcessor,
  type FileProcessor,
  type FileProcessingResult,
} from './FileProcessor';
import { convertDocumentByPath } from './documentConvert';
import { isSupportedDocument } from './documentConvertCore';

// info 文件处理编排服务
export class FileProcessingService {
  private processors: FileProcessor[] = [];

  constructor() {
    this.registerDefaultProcessors();
  }

  // info 注册默认处理器
  private registerDefaultProcessors(): void {
    this.processors.push(
      new PdfProcessor(),
      new DocxProcessor(),
      new XlsxProcessor(),
      new CsvProcessor(),
      new TextProcessor(),
      new HtmlProcessor(),
      new JsonProcessor(),
    );
  }

  // info 注册自定义处理器
  registerProcessor(processor: FileProcessor): void {
    this.processors.push(processor);
  }

  // info 获取匹配文件路径的处理器
  getProcessor(filePath: string): FileProcessor | null {
    const ext = path.extname(filePath).toLowerCase();

    // info 优先按扩展名精确匹配
    for (const processor of this.processors) {
      if (processor.supportedExtensions.includes(ext)) {
        return processor;
      }
    }

    // info 回退：使用 canHandle 方法匹配
    for (const processor of this.processors) {
      if (processor.canHandle(filePath)) {
        return processor;
      }
    }

    return null;
  }

  // info 处理单个文件
  async processFile(filePath: string): Promise<FileProcessingResult> {
    const processor = this.getProcessor(filePath);
    if (!processor) {
      aiLogger.warn(`[FileProcessingService] 未找到文件处理器: ${filePath}`);
      // info 统一文档转换入口兜底（pptx/epub 等无专用处理器的受支持格式）
      if (isSupportedDocument(filePath)) {
        const converted = await convertDocumentByPath(filePath);
        if (converted.ok) {
          return {
            text: converted.markdown,
            success: true,
            metadata: { format: converted.format, converter: 'documentConvert' },
          };
        }
        return { text: '', success: false, error: converted.error };
      }
      // info 回退到纯文本读取
      try {
        const fs = await import('fs');
        const content = fs.readFileSync(filePath, 'utf-8');
        return { text: content.trim(), success: true };
      } catch (fsError) {
        aiLogger.error(`[FileProcessingService] 文件读取失败: ${String(fsError)}`);
        return { text: '', success: false, error: String(fsError) };
      }
    }

    aiLogger.info(`[FileProcessingService] 使用 ${processor.type} 处理器处理: ${filePath}`);
    const result = await processor.process(filePath);
    if (!result.success) {
      aiLogger.warn(`[FileProcessingService] 文件处理失败: ${filePath}, error: ${result.error}`);
    }
    return result;
  }

  // info 批量处理多个文件
  async processFiles(filePaths: string[]): Promise<Map<string, FileProcessingResult>> {
    const results = new Map<string, FileProcessingResult>();

    for (const filePath of filePaths) {
      try {
        const result = await this.processFile(filePath);
        results.set(filePath, result);
      } catch (error) {
        aiLogger.error(`[FileProcessingService] 文件处理失败: ${filePath} - ${String(error)}`);
        results.set(filePath, { text: '', success: false, error: String(error) });
      }
    }

    return results;
  }

  // info 获取所有支持的扩展名列表
  getSupportedExtensions(): string[] {
    const extSet = new Set<string>();
    for (const processor of this.processors) {
      for (const ext of processor.supportedExtensions) {
        extSet.add(ext);
      }
    }
    return Array.from(extSet).sort();
  }
}

// info 全局单例
export const fileProcessingService = new FileProcessingService();