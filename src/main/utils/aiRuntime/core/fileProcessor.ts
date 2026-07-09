// info fileProcessor — 多模态消息的文件 part 预处理
// info P0-C: 把 file:// 和本地路径形式的 ImagePart/FilePart 读出字节内联为 data URL
// info 避免 AI SDK convertToModelMessages 原样把 file:// 发给 Provider 导致 400
// info 参考 cherry-studio messages/fileProcessor.ts

import { readFile } from 'fs/promises';
import { existsSync, statSync } from 'fs';
import { resolve, isAbsolute, normalize } from 'path';
import { aiLogger } from '../../logger';
import { inferMediaType } from './mediaTypeInference';

// info 支持的 part 类型（与 AI SDK TextPart/ImagePart/FilePart 对齐）
interface ImageLikePart {
  type: 'image';
  image: string | Uint8Array | Buffer | URL;
  mimeType?: string;
}
interface FileLikePart {
  type: 'file';
  data: string | Uint8Array | Buffer | URL;
  mimeType?: string;
}
type AnyFilePart = ImageLikePart | FileLikePart | { type: string };

// info 判断字符串是否为本地文件路径（需内联）
// info 触发条件：file:// 协议 OR 绝对路径 OR 相对路径且文件存在
function isLocalFileReference(value: unknown): boolean {
  if (typeof value !== 'string' || value.length === 0) return false;
  // info 已经是 data URL → 无需处理
  if (value.startsWith('data:')) return false;
  // info http(s) URL → 不处理
  if (value.startsWith('http://') || value.startsWith('https://')) return false;
  // info file:// 协议
  if (value.startsWith('file://')) return true;
  // info 绝对路径
  if (isAbsolute(value)) return true;
  // info 相对路径但文件实际存在（保守判断，避免误判普通字符串）
  try {
    return existsSync(resolve(value));
  } catch {
    return false;
  }
}

// info 把 file:// URL 转换为本地路径
function fileUrlToPath(url: string): string {
  if (url.startsWith('file://')) {
    // info Windows: file:///D:/path → D:/path；POSIX: file:///path → /path
    const stripped = url.slice('file://'.length);
    // info Windows drive letter 场景：/D:/foo → D:/foo
    if (/^\/[a-zA-Z]:/.test(stripped)) {
      return normalize(stripped.slice(1));
    }
    return normalize(stripped);
  }
  return url;
}

// info 读取文件并返回 base64 data URL
async function readAsDataUrl(
  filePath: string,
  fallbackMimeType?: string,
): Promise<string | null> {
  try {
    const localPath = fileUrlToPath(filePath);
    // info 校验文件存在 + 可读
    if (!existsSync(localPath)) {
      aiLogger.warn(`[fileProcessor] 文件不存在: ${localPath}`);
      return null;
    }
    const stat = statSync(localPath);
    if (!stat.isFile()) {
      aiLogger.warn(`[fileProcessor] 不是文件: ${localPath}`);
      return null;
    }

    // info 大小限制：50MB（避免主进程 OOM）
    const MAX_FILE_SIZE = 50 * 1024 * 1024;
    if (stat.size > MAX_FILE_SIZE) {
      aiLogger.warn(
        `[fileProcessor] 文件过大跳过内联: ${localPath}, size=${stat.size}`,
      );
      return null;
    }

    const buffer = await readFile(localPath);
    const mimeType = fallbackMimeType ?? inferMediaType(localPath);
    const base64 = buffer.toString('base64');
    return `data:${mimeType};base64,${base64}`;
  } catch (err) {
    aiLogger.warn(
      `[fileProcessor] 读取文件失败: ${filePath}, error=${err instanceof Error ? err.message : String(err)}`,
    );
    return null;
  }
}

// info 拆分 data URL（data:<mediaType>[;base64],<base64>）为纯 base64 与 mediaType
// info 与 AI SDK 内部 splitDataUrl 语义一致：以首个逗号分隔
function splitDataUrl(dataUrl: string): { base64: string; mediaType: string } | null {
  const commaIdx = dataUrl.indexOf(',');
  if (commaIdx < 0) return null;
  const header = dataUrl.slice(0, commaIdx);
  const base64 = dataUrl.slice(commaIdx + 1);
  // info header 形如 "data:image/png;base64"，提取冒号后、分号/逗号前的 mediaType
  const mediaTypeMatch = header.match(/^data:([^;,]+)/);
  const mediaType = mediaTypeMatch ? mediaTypeMatch[1] : '';
  if (!mediaType || !base64) return null;
  return { base64, mediaType };
}

// info 把 data URL 归一化为「纯 base64 + mediaType」
// info 原因：AI SDK downloadAssets 会把完整 data URL 当作可下载 URL，默认下载器拒绝 data: 协议并抛 DownloadError
// info 传纯 base64 字符串可让 SDK 走内联路径跳过下载（对齐 cherry-studio 内联 base64 的最终态）
function normalizeDataUrlToBase64(
  value: string,
  fallbackMimeType?: string,
): { data: string; mimeType?: string } {
  const parsed = splitDataUrl(value);
  if (!parsed) {
    // info 非标准 data URL，原样返回交由下游处理
    return { data: value, mimeType: fallbackMimeType };
  }
  return { data: parsed.base64, mimeType: parsed.mediaType };
}

// info 处理单个 image part — 本地路径内联为 data URL，data URL 再归一化为纯 base64
async function processImagePart(part: ImageLikePart): Promise<ImageLikePart | null> {
  let image = part.image;
  let mimeType = part.mimeType;

  // info 本地文件路径 / file:// → 读取字节内联为 data URL
  if (isLocalFileReference(image)) {
    const dataUrl = await readAsDataUrl(image as string, mimeType);
    if (!dataUrl) return null;
    image = dataUrl;
  }

  // info data URL → 纯 base64 + mediaType（避免 SDK 下载 data: 抛错）
  if (typeof image === 'string' && image.startsWith('data:')) {
    const normalized = normalizeDataUrlToBase64(image, mimeType);
    image = normalized.data;
    mimeType = normalized.mimeType;
  }

  return { ...part, image, mimeType };
}

// info 处理单个 file part — 本地路径内联为 data URL，data URL 再归一化为纯 base64
async function processFilePart(part: FileLikePart): Promise<FileLikePart | null> {
  let data = part.data;
  let mimeType = part.mimeType;

  // info 本地文件路径 / file:// → 读取字节内联为 data URL
  if (isLocalFileReference(data)) {
    const dataUrl = await readAsDataUrl(data as string, mimeType);
    if (!dataUrl) return null;
    data = dataUrl;
  }

  // info data URL → 纯 base64 + mediaType（避免 SDK 下载 data: 抛错）
  if (typeof data === 'string' && data.startsWith('data:')) {
    const normalized = normalizeDataUrlToBase64(data, mimeType);
    data = normalized.data;
    mimeType = normalized.mimeType;
  }

  return { ...part, data, mimeType };
}

// info 处理消息内容数组 — 把本地文件 part 内联为 data URL
// info 无法读取的 part 被丢弃（带 warn 日志），不阻断整条消息
export async function resolveLocalFileParts(
  content: unknown,
): Promise<unknown> {
  if (!Array.isArray(content)) return content;

  const result: AnyFilePart[] = [];
  for (const part of content as AnyFilePart[]) {
    if (!part || typeof part !== 'object' || typeof part.type !== 'string') {
      // info 非 part 结构 → 原样保留（可能是 string/other）
      result.push(part);
      continue;
    }

    if (part.type === 'image') {
      const processed = await processImagePart(part as ImageLikePart);
      if (processed) result.push(processed);
      // info 读取失败的 part 直接丢弃
      continue;
    }

    if (part.type === 'file') {
      const processed = await processFilePart(part as FileLikePart);
      if (processed) result.push(processed);
      continue;
    }

    // info 其他类型 part（text/tool-call/tool-result）原样保留
    result.push(part);
  }

  return result;
}

// info 顶层入口：处理 ModelMessage 数组中所有消息的 content
// info 仅处理数组形式的 content（多模态），string content 直接透传
export async function resolveMessagePartsInMessages<T extends { content: unknown }>(
  messages: T[],
): Promise<T[]> {
  const result: T[] = [];
  for (const msg of messages) {
    if (Array.isArray(msg.content)) {
      const resolved = await resolveLocalFileParts(msg.content);
      result.push({ ...msg, content: resolved });
    } else {
      result.push(msg);
    }
  }
  return result;
}
