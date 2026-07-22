import {
  FileProcessorHandler,
  OcrResult,
  MarkdownResult,
  ProgressCallback,
} from './FileProcessorHandler';
import { FileProcessorFeature } from './FileProcessorHandler';

/**
 * MinerU 文档解析服务
 * 高性能文档解析引擎，支持 PDF 转 Markdown
 */
export class MineruService implements FileProcessorHandler {
  readonly id = 'mineru';
  readonly supportedFeatures: FileProcessorFeature[] = ['document_to_markdown'];

  isAvailable(): boolean {
    return true; // 全平台支持
  }

  async imageToText(
    _filePath: string,
    _options?: Record<string, unknown>,
    _signal?: AbortSignal,
    _onProgress?: ProgressCallback,
  ): Promise<OcrResult> {
    throw new Error('MinerU does not support image_to_text');
  }

  async documentToMarkdown(
    filePath: string,
    _options?: Record<string, unknown>,
    signal?: AbortSignal,
    _onProgress?: ProgressCallback,
  ): Promise<MarkdownResult> {
    const { execFile } = await import('node:child_process');
    const { promisify } = await import('node:util');
    const execFileAsync = promisify(execFile);

    const { stdout } = await execFileAsync('mineru', [filePath], {
      maxBuffer: 50 * 1024 * 1024, // 50MB
      signal, // Pass signal for cancellation
    });

    return { markdown: stdout };
  }
}
