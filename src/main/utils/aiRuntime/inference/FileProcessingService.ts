import { loadPdfJs } from '../../pdf/pdfjsLoader';
import { fileProcessorRegistry } from './FileProcessorRegistry';
import {
  FileProcessorHandler,
  FileProcessorFeature,
} from './FileProcessorHandler';
import {
  assertFileTypeSupported,
  resolveProcessorConfigByFeature,
} from './resolveProcessorConfig';
import { LocalPaddleOcrDocumentHandler } from './LocalPaddleOcrDocumentHandler';
import { OvOcrService } from './OvOcrService';
import { MineruService } from './MineruService';
import { OpenMineruService } from './OpenMineruService';
import { Doc2xService } from './Doc2xService';
import { MistralOcrService } from './MistralOcrService';
import { TesseractHandler } from './TesseractHandler';
import { SystemOcrHandler } from './SystemOcrHandler';
import { RemotePaddleOcrHandler } from './RemotePaddleOcrHandler';
import { jobManager } from '../job/JobManager';
import { Job, CreateJobOptions, ListJobsOptions } from '../job/types';

/**
 * 文件处理服务
 * 通过注册中心统一管理所有处理器的路由和执行
 */
class FileProcessingService {
  constructor() {
    this.initializeProcessors();
  }

  /** 注册所有处理器到注册器 */
  private initializeProcessors(): void {
    // 内置 OCR 处理器
    fileProcessorRegistry.register(new TesseractHandler());
    fileProcessorRegistry.register(new SystemOcrHandler());
    fileProcessorRegistry.register(new LocalPaddleOcrDocumentHandler());
    fileProcessorRegistry.register(new RemotePaddleOcrHandler());
    // 未接入的处理器（isAvailable 恒 false，getAvailable 会过滤掉）
    fileProcessorRegistry.register(new OvOcrService());
    fileProcessorRegistry.register(new OpenMineruService());
    // 远程/本地文档处理器（isAvailable 按运行时能力检测）
    fileProcessorRegistry.register(new MineruService());
    fileProcessorRegistry.register(new Doc2xService());
    fileProcessorRegistry.register(new MistralOcrService());
  }

  /** 处理图片文件（OCR），支持取消 */
  async processImage(
    filePath: string,
    signal?: AbortSignal,
    onProgress?: (progress: number) => void,
  ): Promise<{ text: string }> {
    const processor = await this.resolveProcessor('image_to_text');
    if (!processor) {
      throw new Error('No available processor for image_to_text');
    }
    // 校验文件类型
    assertFileTypeSupported(filePath, { inputs: ['image'] });
    const result = await processor.imageToText(
      filePath,
      {},
      signal,
      onProgress,
    );
    return { text: result.text };
  }

  /** 处理 PDF 文件（文本提取） */
  async processPdf(filePath: string): Promise<{ text: string }> {
    const pdfjs = await loadPdfJs();
    const doc = await pdfjs.getDocument(filePath).promise;
    const texts: string[] = [];
    for (let i = 1; i <= doc.numPages; i++) {
      const page = await doc.getPage(i);
      const content = await page.getTextContent();
      const pageText = content.items
        .map((item) => {
          if ('str' in item) return item.str;
          return '';
        })
        .join(' ');
      if (pageText.trim()) {
        texts.push(pageText);
      }
    }
    return { text: texts.join('\n') };
  }

  /** 文档转 Markdown，支持取消 */
  async documentToMarkdown(
    filePath: string,
    processorId?: string,
    options?: Record<string, unknown>,
    signal?: AbortSignal,
    onProgress?: (progress: number) => void,
  ): Promise<{ markdown: string }> {
    const feature: FileProcessorFeature = 'document_to_markdown';

    // 校验 output 路径（document_to_markdown 必须提供保存路径）
    if (!options?.output || typeof options.output !== 'string') {
      throw new Error('document_to_markdown 必须提供 output 路径（options.output）')
    }

    const processor = processorId
      ? fileProcessorRegistry.get(processorId)
      : fileProcessorRegistry.getAvailable(feature)[0];

    if (!processor) {
      throw new Error(`No available processor for ${feature}`);
    }

    // 校验文件类型
    assertFileTypeSupported(filePath, { inputs: ['image', 'pdf', 'docx'] });

    const result = await processor.documentToMarkdown(
      filePath,
      options,
      signal,
      onProgress,
    );
    return { markdown: result.markdown };
  }

  /** 获取指定能力的所有可用处理器列表 */
  getAvailableProcessors(
    feature: FileProcessorFeature,
  ): FileProcessorHandler[] {
    return fileProcessorRegistry.getAvailable(feature);
  }

  /**
   * 创建并执行文件处理作业
   * 通过 JobManager 管理作业生命周期，支持取消和进度报告
   */
  async startJob(
    feature: FileProcessorFeature,
    processorId: string,
    filePath: string,
    options?: Record<string, unknown>,
  ): Promise<string> {
    const createOptions: CreateJobOptions = {
      mode: 'background',
      feature,
      processorId,
      filePath,
      options: options || {},
    }
    return jobManager.createAndStart(createOptions)
  }

  /**
   * 取消作业
   */
  cancelJob(jobId: string): boolean {
    return jobManager.cancel(jobId)
  }

  /**
   * 获取作业状态
   */
  getJob(jobId: string): Job | undefined {
    return jobManager.getJob(jobId)
  }

  /**
   * 查询作业列表
   */
  listJobs(options?: ListJobsOptions): Job[] {
    return jobManager.listJobs(options)
  }

  /**
   * 清理过期作业
   */
  cleanupJobs(maxAgeMs?: number): void {
    jobManager.cleanup(maxAgeMs)
  }

  /** 解析默认处理器配置，优先使用用户设置，其次使用平台默认值 */
  private async resolveProcessor(
    feature: FileProcessorFeature,
  ): Promise<FileProcessorHandler | null> {
    try {
      const config = await resolveProcessorConfigByFeature(feature);
      return config.handler;
    } catch {
      return null;
    }
  }
}

export const fileProcessingService = new FileProcessingService();
