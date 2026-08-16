import { execSync } from 'node:child_process';
import {
  FileProcessorHandler,
  OcrResult,
  MarkdownResult,
  ProgressCallback,
} from './FileProcessorHandler';
import { FileProcessorFeature } from './FileProcessorHandler';
import { aiLogger } from '../../logger';

// info 递归查找输出目录中 MinerU 生成的 .md 文件（输出目录可能嵌套）
async function findMarkdownFile(dir: string): Promise<string | null> {
  const { readdir } = await import('node:fs/promises');
  const { join } = await import('node:path');
  const entries = await readdir(dir, { withFileTypes: true });
  for (const entry of entries) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      const found = await findMarkdownFile(full);
      if (found) return found;
    } else if (entry.isFile() && entry.name.endsWith('.md')) {
      return full;
    }
  }
  return null;
}

/**
 * MinerU 文档解析服务
 * 高性能文档解析引擎，支持 PDF 转 Markdown
 * 依赖本地 mineru CLI（pip 安装），结果写入输出目录的 .md 文件，stdout 仅为进度日志
 */
export class MineruService implements FileProcessorHandler {
  readonly id = 'mineru';
  readonly supportedFeatures: FileProcessorFeature[] = ['document_to_markdown'];

  // 缓存命令检测结果，避免重复探测
  private _available: boolean | null = null;

  isAvailable(): boolean {
    if (this._available !== null) return this._available;
    // info 检测 mineru 命令是否真实存在，避免向用户声明可用后调用必然失败
    try {
      execSync('mineru --version', { stdio: 'pipe', timeout: 8000, windowsHide: true });
      this._available = true;
    } catch {
      aiLogger.info('[MineruService] mineru CLI not found, service unavailable');
      this._available = false;
    }
    return this._available;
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
    if (!this.isAvailable()) {
      throw new Error('mineru CLI is not available, please install it first (pip install mineru)');
    }
    const { execFile } = await import('node:child_process');
    const { promisify } = await import('node:util');
    const { mkdtemp, rm, readFile } = await import('node:fs/promises');
    const { tmpdir } = await import('node:os');
    const { join } = await import('node:path');
    const execFileAsync = promisify(execFile);

    // info 使用临时输出目录，避免污染工作目录
    const outDir = await mkdtemp(join(tmpdir(), 'mineru-'));
    try {
      // info MinerU 解析结果写入输出目录（-o 指定），stdout 是进度日志
      await execFileAsync('mineru', ['-p', filePath, '-o', outDir], {
        maxBuffer: 50 * 1024 * 1024,
        signal,
      });
      // info 从输出目录读取生成的 .md 文件
      const mdFile = await findMarkdownFile(outDir);
      if (!mdFile) {
        throw new Error('MinerU 未生成 Markdown 输出');
      }
      const markdown = await readFile(mdFile, 'utf-8');
      return { markdown };
    } finally {
      await rm(outDir, { recursive: true, force: true });
    }
  }
}
