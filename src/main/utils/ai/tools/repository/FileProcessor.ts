// info 文件处理器：支持 PDF、DOCX、XLSX、CSV、TXT、HTML、JSON 等格式的文本提取
// info 使用注册表模式，每种文件类型实现 FileProcessor 接口

import * as fs from 'fs';
import * as path from 'path';
import { aiLogger } from '../../../logger';

// info 支持的文件处理器类型
export type FileProcessorType = 'pdf' | 'docx' | 'xlsx' | 'csv' | 'text' | 'html' | 'json';

// info 文件处理结果
export interface FileProcessingResult {
  text: string;
  success: boolean;
  error?: string;
  metadata?: Record<string, unknown>;
}

// info 文件处理器接口
export interface FileProcessor {
  type: FileProcessorType;
  supportedExtensions: string[];
  process(filePath: string): Promise<FileProcessingResult>;
  canHandle(filePath: string): boolean;
}

// info PDF 处理器：使用 pdfjs-dist 提取文本
export class PdfProcessor implements FileProcessor {
  type: FileProcessorType = 'pdf';
  supportedExtensions = ['.pdf'];

  canHandle(filePath: string): boolean {
    return this.supportedExtensions.includes(path.extname(filePath).toLowerCase());
  }

  async process(filePath: string): Promise<FileProcessingResult> {
    try {
      // info 动态导入 pdfjs-dist（避免 Worker 加载）
      const pdfjs = await import('pdfjs-dist');
      pdfjs.GlobalWorkerOptions.workerSrc = '';

      const doc = await pdfjs.getDocument(filePath).promise;
      const texts: string[] = [];

      for (let i = 1; i <= doc.numPages; i++) {
        const page = await doc.getPage(i);
        const content = await page.getTextContent();
        const pageText = content.items
          .map((item: Record<string, unknown>) => {
            if ('str' in item) return String(item.str);
            return '';
          })
          .join(' ');
        if (pageText.trim()) {
          texts.push(pageText.trim());
        }
      }

      return {
        text: texts.join('\n\n'),
        success: true,
        metadata: { pageCount: doc.numPages },
      };
    } catch (error) {
      aiLogger.error(`[FileProcessor] PDF 处理失败: ${String(error)}`);
      return { text: '', success: false, error: String(error) };
    }
  }
}

// info DOCX 处理器：使用 mammoth 转换为文本
export class DocxProcessor implements FileProcessor {
  type: FileProcessorType = 'docx';
  supportedExtensions = ['.docx'];

  canHandle(filePath: string): boolean {
    return this.supportedExtensions.includes(path.extname(filePath).toLowerCase());
  }

  async process(filePath: string): Promise<FileProcessingResult> {
    try {
      const mammoth = await import('mammoth');
      const result = await mammoth.extractRawText({ path: filePath });
      return { text: result.value.trim(), success: true };
    } catch (error) {
      aiLogger.error(`[FileProcessor] DOCX 处理失败: ${String(error)}`);
      return { text: '', success: false, error: String(error) };
    }
  }
}

// info XLSX 处理器：使用 xlsx 提取所有单元格文本
export class XlsxProcessor implements FileProcessor {
  type: FileProcessorType = 'xlsx';
  supportedExtensions = ['.xlsx', '.xls'];

  canHandle(filePath: string): boolean {
    return this.supportedExtensions.includes(path.extname(filePath).toLowerCase());
  }

  async process(filePath: string): Promise<FileProcessingResult> {
    try {
      const XLSX = await import('xlsx');
      const workbook = XLSX.readFile(filePath, { type: 'file' });
      const texts: string[] = [];

      for (const sheetName of workbook.SheetNames) {
        const sheet = workbook.Sheets[sheetName];
        // info 将工作表转换为 CSV 格式的文本
        const csvText = XLSX.utils.sheet_to_csv(sheet, { blankrows: false });
        if (csvText.trim()) {
          texts.push(`【工作表: ${sheetName}】\n${csvText.trim()}`);
        }
      }

      return {
        text: texts.join('\n\n'),
        success: true,
        metadata: {
          sheetCount: workbook.SheetNames.length,
          sheetNames: workbook.SheetNames,
        },
      };
    } catch (error) {
      aiLogger.error(`[FileProcessor] XLSX 处理失败: ${String(error)}`);
      return { text: '', success: false, error: String(error) };
    }
  }
}

// info CSV 处理器：直接读取为文本
export class CsvProcessor implements FileProcessor {
  type: FileProcessorType = 'csv';
  supportedExtensions = ['.csv'];

  canHandle(filePath: string): boolean {
    return this.supportedExtensions.includes(path.extname(filePath).toLowerCase());
  }

  async process(filePath: string): Promise<FileProcessingResult> {
    try {
      const content = fs.readFileSync(filePath, 'utf-8');
      return { text: content.trim(), success: true };
    } catch (error) {
      aiLogger.error(`[FileProcessor] CSV 处理失败: ${String(error)}`);
      return { text: '', success: false, error: String(error) };
    }
  }
}

// info 文本处理器：读取 .txt、.md 等纯文本文件（默认回退处理器）
export class TextProcessor implements FileProcessor {
  type: FileProcessorType = 'text';
  supportedExtensions = ['.txt', '.md', '.text', '.log', '.conf', '.ini', '.yaml', '.yml', '.toml'];

  canHandle(filePath: string): boolean {
    return this.supportedExtensions.includes(path.extname(filePath).toLowerCase());
  }

  async process(filePath: string): Promise<FileProcessingResult> {
    try {
      const content = fs.readFileSync(filePath, 'utf-8');
      return { text: content.trim(), success: true };
    } catch (error) {
      aiLogger.error(`[FileProcessor] 文本处理失败: ${String(error)}`);
      return { text: '', success: false, error: String(error) };
    }
  }
}

// info HTML 处理器：剥离 HTML 标签提取纯文本
export class HtmlProcessor implements FileProcessor {
  type: FileProcessorType = 'html';
  supportedExtensions = ['.html', '.htm'];

  canHandle(filePath: string): boolean {
    return this.supportedExtensions.includes(path.extname(filePath).toLowerCase());
  }

  async process(filePath: string): Promise<FileProcessingResult> {
    try {
      const content = fs.readFileSync(filePath, 'utf-8');
      // info 剥离 HTML 标签，保留文本内容
      const text = content
        .replace(/<style[^>]*>[\s\S]*?<\/style>/gi, '')
        .replace(/<script[^>]*>[\s\S]*?<\/script>/gi, '')
        .replace(/<[^>]+>/g, '')
        .replace(/&nbsp;/g, ' ')
        .replace(/&amp;/g, '&')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&quot;/g, '"')
        .replace(/&#39;/g, "'")
        .replace(/\n{3,}/g, '\n\n')
        .trim();
      return { text, success: true };
    } catch (error) {
      aiLogger.error(`[FileProcessor] HTML 处理失败: ${String(error)}`);
      return { text: '', success: false, error: String(error) };
    }
  }
}

// info JSON 处理器：pretty-print JSON 为文本
export class JsonProcessor implements FileProcessor {
  type: FileProcessorType = 'json';
  supportedExtensions = ['.json'];

  canHandle(filePath: string): boolean {
    return this.supportedExtensions.includes(path.extname(filePath).toLowerCase());
  }

  async process(filePath: string): Promise<FileProcessingResult> {
    try {
      const content = fs.readFileSync(filePath, 'utf-8');
      // info 尝试解析并漂亮打印 JSON
      const parsed = JSON.parse(content);
      return { text: JSON.stringify(parsed, null, 2), success: true };
    } catch (error) {
      // info 如果 JSON 解析失败，回退到纯文本读取
      aiLogger.warn(`[FileProcessor] JSON 解析失败，回退到文本读取: ${String(error)}`);
      try {
        const content = fs.readFileSync(filePath, 'utf-8');
        return { text: content.trim(), success: true };
      } catch (fallbackError) {
        aiLogger.error(`[FileProcessor] JSON 处理失败: ${String(fallbackError)}`);
        return { text: '', success: false, error: String(fallbackError) };
      }
    }
  }
}