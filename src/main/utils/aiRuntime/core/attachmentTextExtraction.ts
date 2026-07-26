// info 附件文本提取：将文档/文本文件转为纯文本
// info 支持 PDF/DOCX/XLSX/XLS/CSV/HTML/JSON/TXT/MD 等格式
// info 带 30 分钟内存缓存，避免重复提取

import { readFile, stat } from 'fs/promises';
import { extname } from 'path';
import { aiLogger } from '../../logger';
import { fileProcessingService } from '../inference/FileProcessingService';

/** 缓存 TTL：30 分钟 */
const CACHE_TTL_MS = 30 * 60 * 1000;

/** 缓存条目 */
interface CacheEntry {
  /** 提取的文本，null 表示二进制不可提取 */
  text: string | null;
  /** 缓存过期时间戳（毫秒） */
  expiresAt: number;
}

/** 提取结果缓存：key = `${filePath}:${mtime}:${size}` */
const extractionCache = new Map<string, CacheEntry>();

/** 提取选项 */
export interface ExtractOptions {
  /** 取消信号 */
  signal?: AbortSignal;
  /** 文件 mtime（用于缓存 key，未提供则自动 stat） */
  mtime?: number;
  /** 文件 size（用于缓存 key，未提供则自动 stat） */
  size?: number;
}

/** 模型可见提示：文档无可提取文本（扫描件/纯图片文档） */
export function noExtractableTextNote(filename: string): string {
  return `No extractable text found in "${filename}" - it may be a scanned or image-only document.`;
}

/** 判断错误是否为取消信号导致的 AbortError */
function isAbortError(err: unknown): boolean {
  if (err instanceof DOMException && err.name === 'AbortError') return true;
  if (err instanceof Error && err.message === 'download cancelled') return true;
  if (err instanceof Error && err.name === 'AbortError') return true;
  return false;
}

/** 取扩展名（小写、去点） */
function getBareExt(filePath: string): string {
  const ext = extname(filePath).toLowerCase();
  return ext.startsWith('.') ? ext.slice(1) : ext;
}

/** 构造缓存 key */
function buildCacheKey(filePath: string, mtime: number, size: number): string {
  return `doc-extraction:${filePath}:${mtime}:${size}`;
}

/** 清理过期缓存条目（惰性清理） */
function evictExpiredCache(): void {
  const now = Date.now();
  for (const [key, entry] of extractionCache) {
    if (entry.expiresAt <= now) {
      extractionCache.delete(key);
    }
  }
}

/**
 * 提取 PDF 文本：复用 FileProcessingService.processPdf
 * 该方法内部使用 pdfjs-dist 按页提取文本并按页拼接
 */
async function extractPdfText(filePath: string, signal?: AbortSignal): Promise<string> {
  if (signal?.aborted) throw signal.reason ?? new Error('Aborted');
  const result = await fileProcessingService.processPdf(filePath);
  if (signal?.aborted) throw signal.reason ?? new Error('Aborted');
  return result.text.trim();
}

/** 提取 DOCX 文本：使用 mammoth 提取纯文本 */
async function extractDocxText(filePath: string, signal?: AbortSignal): Promise<string> {
  if (signal?.aborted) throw signal.reason ?? new Error('Aborted');
  const mammoth = await import('mammoth');
  if (signal?.aborted) throw signal.reason ?? new Error('Aborted');
  const result = await mammoth.extractRawText({ path: filePath });
  return result.value.trim();
}

/** 提取 XLSX/XLS 文本：使用 xlsx 库按工作表转为 CSV 拼接 */
async function extractXlsxText(filePath: string, signal?: AbortSignal): Promise<string> {
  if (signal?.aborted) throw signal.reason ?? new Error('Aborted');
  const XLSX = await import('xlsx');
  if (signal?.aborted) throw signal.reason ?? new Error('Aborted');
  const workbook = XLSX.readFile(filePath, { type: 'file' });
  const texts: string[] = [];
  for (const sheetName of workbook.SheetNames) {
    if (signal?.aborted) throw signal.reason ?? new Error('Aborted');
    const sheet = workbook.Sheets[sheetName];
    // info 工作表转 CSV，跳过空行
    const csvText = XLSX.utils.sheet_to_csv(sheet, { blankrows: false });
    if (csvText.trim()) {
      texts.push(`【工作表: ${sheetName}】\n${csvText.trim()}`);
    }
  }
  return texts.join('\n\n');
}

/** 提取 HTML 文本：剥离标签后保留纯文本 */
function extractHtmlText(content: string): string {
  return content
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
}

/** 提取 JSON 文本：解析后 pretty-print，失败则回退原文 */
function extractJsonText(content: string): string {
  try {
    const parsed = JSON.parse(content);
    return JSON.stringify(parsed, null, 2);
  } catch {
    // info 解析失败时回退到原文
    return content.trim();
  }
}

/** 直接读取文本文件（utf-8） */
async function readTextFile(filePath: string, signal?: AbortSignal): Promise<string> {
  if (signal?.aborted) throw signal.reason ?? new Error('Aborted');
  const content = await readFile(filePath, 'utf-8');
  return content.trim();
}

/**
 * 根据扩展名分发到对应提取器
 * 返回 null 表示该文件为二进制/不支持提取（上层可显示不支持提示）
 * 抛出异常表示读取或解析失败
 */
async function extractByExt(
  filePath: string,
  ext: string,
  signal?: AbortSignal,
): Promise<string | null> {
  // info PDF：复用文件处理服务
  if (ext === 'pdf') {
    return await extractPdfText(filePath, signal);
  }

  // info DOCX：使用 mammoth
  if (ext === 'docx') {
    return await extractDocxText(filePath, signal);
  }

  // info XLSX/XLS：使用 xlsx 库
  if (ext === 'xlsx' || ext === 'xls') {
    return await extractXlsxText(filePath, signal);
  }

  // info 纯文本类：直接读取
  if (
    ext === 'txt' ||
    ext === 'md' ||
    ext === 'markdown' ||
    ext === 'text' ||
    ext === 'log' ||
    ext === 'conf' ||
    ext === 'ini' ||
    ext === 'yaml' ||
    ext === 'yml' ||
    ext === 'toml' ||
    ext === 'csv' ||
    ext === 'tsv'
  ) {
    return await readTextFile(filePath, signal);
  }

  // info HTML/HTM：剥离标签
  if (ext === 'html' || ext === 'htm') {
    const content = await readFile(filePath, 'utf-8');
    return extractHtmlText(content);
  }

  // info JSON：pretty-print
  if (ext === 'json') {
    const content = await readFile(filePath, 'utf-8');
    return extractJsonText(content);
  }

  // info 代码类文件：当作文本读取
  if (
    ext === 'js' ||
    ext === 'jsx' ||
    ext === 'ts' ||
    ext === 'tsx' ||
    ext === 'py' ||
    ext === 'java' ||
    ext === 'c' ||
    ext === 'cpp' ||
    ext === 'h' ||
    ext === 'hpp' ||
    ext === 'cs' ||
    ext === 'go' ||
    ext === 'rs' ||
    ext === 'rb' ||
    ext === 'php' ||
    ext === 'sh' ||
    ext === 'bash' ||
    ext === 'zsh' ||
    ext === 'bat' ||
    ext === 'ps1' ||
    ext === 'sql' ||
    ext === 'xml' ||
    ext === 'svg' ||
    ext === 'css' ||
    ext === 'scss' ||
    ext === 'less' ||
    ext === 'vue' ||
    ext === 'svelte'
  ) {
    return await readTextFile(filePath, signal);
  }

  // info 无扩展名或未知扩展名：尝试当作文本读取，二进制则返回 null
  if (!ext) {
    const buffer = await readFile(filePath);
    // info 简单二进制检测：包含 NULL 字节视为二进制
    if (buffer.includes(0)) return null;
    return buffer.toString('utf-8').trim();
  }

  // info 不支持的二进制格式（doc/pptx 等）：返回 null
  return null;
}

/**
 * 提取附件纯文本（带 30 分钟缓存）
 *
 * 返回值语义：
 * - `string`：提取到的文本（可能为空字符串，表示扫描件/纯图片文档）
 * - `null`：文件为二进制或格式不支持文本提取
 *
 * 异常语义：
 * - 取消信号到达时抛出 AbortError
 * - 文件读取/解析失败时抛出原始异常
 *
 * @param filePath 文件绝对路径
 * @param mimeType 可选的 MIME 类型（当前按扩展名分发，预留此参数以便后续扩展）
 * @param opts 提取选项（取消信号、缓存 key 输入）
 */
export async function extractAttachmentText(
  filePath: string,
  mimeType?: string,
  opts: ExtractOptions = {},
): Promise<string | null> {
  // info 取消信号检查
  if (opts.signal?.aborted) {
    throw opts.signal.reason ?? new Error('Aborted');
  }

  // info 获取文件元信息（用于缓存 key）
  let mtime = opts.mtime;
  let size = opts.size;
  if (mtime === undefined || size === undefined) {
    // info 文件不可访问时 stat 会抛出原始异常
    const stats = await stat(filePath);
    if (mtime === undefined) mtime = stats.mtimeMs;
    if (size === undefined) size = stats.size;
  }

  // info 缓存命中检查
  const cacheKey = buildCacheKey(filePath, mtime, size);
  const cached = extractionCache.get(cacheKey);
  if (cached !== undefined && cached.expiresAt > Date.now()) {
    return cached.text;
  }

  // info 惰性清理过期条目
  evictExpiredCache();

  // info 取扩展名
  const ext = getBareExt(filePath);

  // info 执行提取：取消信号原样抛出，其他错误记录日志后抛出
  const text = await extractByExt(filePath, ext, opts.signal).catch((err: unknown) => {
    // info 取消信号导致的错误：直接抛出（不记录日志）
    if (opts.signal?.aborted || isAbortError(err)) {
      throw err;
    }
    // info 其他错误：记录详情后抛出（上层决定是否降级）
    aiLogger.error(
      `[attachmentTextExtraction] 提取失败: filePath=${filePath}, ext=${ext}, error=${err instanceof Error ? err.message : String(err)}`,
    );
    throw err;
  });

  // info 写入缓存
  extractionCache.set(cacheKey, {
    text,
    expiresAt: Date.now() + CACHE_TTL_MS,
  });

  aiLogger.debug(
    `[attachmentTextExtraction] 已处理: filePath=${filePath}, ext=${ext}, chars=${text?.length ?? 0}, binary=${text === null}`,
  );

  return text;
}

/** 清空全部缓存（仅供测试使用） */
export function clearExtractionCache(): void {
  extractionCache.clear();
}

/**
 * 判断给定扩展名是否被支持文本提取
 * 用于上层在路由前快速判断是否需要走提取流程
 */
export function isExtractableExt(ext: string): boolean {
  const bare = ext.toLowerCase().startsWith('.') ? ext.toLowerCase().slice(1) : ext.toLowerCase();
  return (
    bare === 'pdf' ||
    bare === 'docx' ||
    bare === 'xlsx' ||
    bare === 'xls' ||
    bare === 'txt' ||
    bare === 'md' ||
    bare === 'markdown' ||
    bare === 'text' ||
    bare === 'log' ||
    bare === 'conf' ||
    bare === 'ini' ||
    bare === 'yaml' ||
    bare === 'yml' ||
    bare === 'toml' ||
    bare === 'csv' ||
    bare === 'tsv' ||
    bare === 'html' ||
    bare === 'htm' ||
    bare === 'json' ||
    bare === 'js' ||
    bare === 'jsx' ||
    bare === 'ts' ||
    bare === 'tsx' ||
    bare === 'py' ||
    bare === 'java' ||
    bare === 'c' ||
    bare === 'cpp' ||
    bare === 'h' ||
    bare === 'hpp' ||
    bare === 'cs' ||
    bare === 'go' ||
    bare === 'rs' ||
    bare === 'rb' ||
    bare === 'php' ||
    bare === 'sh' ||
    bare === 'bash' ||
    bare === 'zsh' ||
    bare === 'bat' ||
    bare === 'ps1' ||
    bare === 'sql' ||
    bare === 'xml' ||
    bare === 'svg' ||
    bare === 'css' ||
    bare === 'scss' ||
    bare === 'less' ||
    bare === 'vue' ||
    bare === 'svelte'
  );
}
