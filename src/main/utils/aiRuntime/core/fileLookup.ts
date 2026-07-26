// info fileLookup - 文件分页读取核心
// info 为 read_file 工具提供实现：按文件名在附件 allow-list 中查找并分页读取文本
// info 图片走 OCR，文档/文本走 extractAttachmentText，音视频/二进制返回不可读提示
// info 失败时返回 { error } 而非抛出（保证代理循环不中断），取消信号则原样抛出

import { extname } from 'path';
import { aiLogger } from '../../logger';
import { fileProcessingService } from '../inference/FileProcessingService';
import { extractAttachmentText, noExtractableTextNote } from './attachmentTextExtraction';
import { surrogateSafeEnd } from './textPaging';
import type { FileAttachmentRef } from './attachmentRouter';

/** 默认分页大小：与内联截断上限保持一致 */
export const READ_FILE_PAGE_SIZE = 8000;

/** read_file 工具描述（模型可见） */
export const READ_FILE_DESCRIPTION = `Read more text from a file the user attached to this conversation.

Attachments are already inlined into the conversation. Only call this when an attachment was truncated (the message says so and names this file) and you need the rest, or to page further through a long file with \`offset\` + \`limit\` (it returns \`nextOffset\` until the end is reached). Do not call it for content already fully inline - especially native images, which you can already see.`;

/** 输入参数 */
export interface ReadFileInput {
  /** 附件名（与附件清单中的 handle 精确匹配） */
  filename: string;
  /** 0-based 字符偏移量，null/undefined 表示从头开始 */
  offset?: number | null;
  /** 最大返回字符数，null/undefined 使用默认分页大小 */
  limit?: number | null;
}

/** 成功读取结果 */
export interface ReadFileOutput {
  /** 当前页文本 */
  text: string;
  /** 提取文本的总字符数（用于分页判断） */
  totalChars: number;
  /** 下一页起始偏移量，缺省表示已到末尾 */
  nextOffset?: number;
}

/** 错误结果 */
export interface ReadFileError {
  /** 模型可见的错误消息（已脱敏，不含路径/entryId） */
  error: string;
}

/** 完整结果：成功或错误 */
export type ReadFileResult = ReadFileOutput | ReadFileError;

/** 解析上下文：当前请求的附件 allow-list */
export interface ReadFileContext {
  attachments: ReadonlyArray<FileAttachmentRef>;
}

/** 判断结果是否为错误 */
export function isReadFileError(result: ReadFileResult): result is ReadFileError {
  return 'error' in result;
}

/** 取扩展名（小写、去点） */
function getBareExt(filePath: string): string {
  const ext = extname(filePath).toLowerCase();
  return ext.startsWith('.') ? ext.slice(1) : ext;
}

/** 图片扩展名集合 */
const IMAGE_EXTS = new Set([
  'png',
  'jpg',
  'jpeg',
  'gif',
  'webp',
  'bmp',
  'tiff',
  'tif',
]);

/** 音频扩展名集合 */
const AUDIO_EXTS = new Set([
  'mp3',
  'wav',
  'ogg',
  'flac',
  'aac',
  'm4a',
  'weba',
  'opus',
]);

/** 视频扩展名集合 */
const VIDEO_EXTS = new Set([
  'mp4',
  'webm',
  'mov',
  'avi',
  'mkv',
  'ogv',
  '3gp',
]);

/** 判断扩展名是否为图片 */
function isImageExt(ext: string): boolean {
  return IMAGE_EXTS.has(ext);
}

/** 判断扩展名是否为音频 */
function isAudioExt(ext: string): boolean {
  return AUDIO_EXTS.has(ext);
}

/** 判断扩展名是否为视频 */
function isVideoExt(ext: string): boolean {
  return VIDEO_EXTS.has(ext);
}

/** 判断错误是否为取消信号导致的 AbortError */
function isAbortError(err: unknown): boolean {
  if (err instanceof DOMException && err.name === 'AbortError') return true;
  if (err instanceof Error && err.message === 'download cancelled') return true;
  if (err instanceof Error && err.name === 'AbortError') return true;
  return false;
}

/** 构造非分页文本结果（短文本/不可读提示） */
function textResult(text: string): ReadFileOutput {
  return { text, totalChars: text.length };
}

/**
 * 对提取的文本进行 UTF-16 代理对安全分页
 *
 * 处理两个边界情况：
 * 1. 起始位置落在低代理项（0xdc00-0xdfff）上：跳过该孤立项
 * 2. 结束位置紧跟高代理项（0xd800-0xdbff）：回退一个 code unit 避免切断代理对
 *
 * 保证 nextOffset 始终能向前推进，避免死循环
 */
function paginate(text: string, offset = 0, limit = READ_FILE_PAGE_SIZE): ReadFileOutput {
  // info 起始位置夹取到 [0, text.length]
  let start = Math.min(Math.max(offset, 0), text.length);

  // info 起始位置落在低代理项上：跳过该孤立项
  const startCode = text.charCodeAt(start);
  if (startCode >= 0xdc00 && startCode <= 0xdfff) {
    start += 1;
  }

  // info 结束位置夹取到 [start, text.length]，并避免切断代理对
  let end = surrogateSafeEnd(text, Math.min(start + limit, text.length));

  // info 保证向前推进：若回退代理对导致页面为空，则取整个代理对
  if (end <= start && start < text.length) {
    end = Math.min(start + 2, text.length);
  }

  return {
    text: text.slice(start, end),
    totalChars: text.length,
    ...(end < text.length ? { nextOffset: end } : {}),
  };
}

/**
 * 按文件名查找附件并分页读取文本
 *
 * 流程：
 * 1. 在 attachments allow-list 中按 handle 精确匹配
 * 2. 根据扩展名判断文件类别
 * 3. 音频/视频/二进制 → 返回不可读提示
 * 4. 图片 → 走 OCR 提取文本
 * 5. 其他 → 走文档文本提取
 * 6. 对提取的文本进行分页返回
 *
 * 失败时返回 `{ error }`（已脱敏），保证代理循环不中断；
 * 取消信号则原样抛出，由上层识别为取消。
 *
 * @param input 输入参数（filename + 可选 offset/limit）
 * @param context 解析上下文（附件 allow-list）
 * @param signal 可选取消信号
 */
export async function lookupFile(
  input: ReadFileInput,
  context: ReadFileContext,
  signal?: AbortSignal,
): Promise<ReadFileResult> {
  // info 在 allow-list 中查找匹配的附件
  const entry = context.attachments.find((a) => a.handle === input.filename);
  if (!entry) {
    // info 未找到：返回可用附件名清单，帮助模型纠正
    const available =
      context.attachments.map((a) => a.handle).join(', ') || '(none)';
    return {
      error: `No attached file named "${input.filename}". Available: ${available}`,
    };
  }

  const filePath = entry.filePath;
  const bareExt = getBareExt(filePath);

  try {
    // info 音频/视频：无文本形式，返回不可读提示
    if (isAudioExt(bareExt) || isVideoExt(bareExt)) {
      const kind = isAudioExt(bareExt) ? 'audio' : 'video';
      return textResult(
        `Cannot read ${kind} file "${entry.handle}" as text.`,
      );
    }

    // info 图片：走 OCR 提取文本
    if (isImageExt(bareExt)) {
      const ocrResult = await fileProcessingService.processImage(filePath, signal);
      const text = ocrResult.text?.trim() ?? '';
      if (!text) {
        return textResult(noExtractableTextNote(entry.handle));
      }
      return paginate(text, input.offset ?? undefined, input.limit ?? undefined);
    }

    // info 其他类型：走文档文本提取
    const text = await extractAttachmentText(filePath, undefined, { signal });

    // info 二进制/不支持：返回不可读提示
    if (text === null) {
      return textResult(
        `Cannot read the attached file "${entry.handle}" as text (unsupported file type).`,
      );
    }

    // info 空文本：返回扫描件提示
    if (!text.trim()) {
      return textResult(noExtractableTextNote(entry.handle));
    }

    // info 分页返回
    return paginate(text, input.offset ?? undefined, input.limit ?? undefined);
  } catch (err) {
    // info 取消信号：原样抛出
    if (signal?.aborted || isAbortError(err)) {
      throw err;
    }

    // info 其他错误：记录详情，返回脱敏消息（不含路径/entryId）
    aiLogger.error(
      `[fileLookup] read_file 失败: filename=${input.filename}, error=${err instanceof Error ? err.message : String(err)}`,
    );
    return { error: `Failed to read attached file "${input.filename}".` };
  }
}

/**
 * 将 read_file 结果投影为 AI SDK 工具结果输出（始终为文本）
 * 用于将 ReadFileResult 转换为模型可见的字符串
 */
export function readFileModelOutput(result: ReadFileResult): {
  type: 'text';
  value: string;
} {
  if (isReadFileError(result)) {
    return { type: 'text', value: result.error };
  }

  // info 有下一页时附加分页提示
  const more =
    result.nextOffset != null
      ? `\n\n[Showing ${result.text.length} of ${result.totalChars} chars. Call read_file again with offset=${result.nextOffset} for more.]`
      : '';

  return { type: 'text', value: result.text + more };
}
