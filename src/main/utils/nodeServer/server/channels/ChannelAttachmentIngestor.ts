/**
 * ChannelAttachmentIngestor — 平台附件摄取
 *
 * 下载平台附件并落盘到 yuna 附件目录，只向调用方返回文件引用（relPath / sha256），
 * 不返回 base64；任何失败都降级为文本提示，不阻塞消息处理。
 */

import { createHash } from 'node:crypto';
import path from 'node:path';
import {
  getYunaAttachmentDir,
  writeYunaAttachmentBuffer,
} from '../ideAsync/yunaImageAttachmentCore';
import {
  ChannelAttachmentFetcher,
  type ChannelAttachmentFetcherDeps,
} from './ChannelAttachmentFetcher';

// info 附件类型
export type ChannelAttachmentKind = 'image' | 'file';

// info 平台附件输入
export interface ChannelAttachmentInput {
  // info 下载地址
  url: string;
  // info 附件类型
  kind: ChannelAttachmentKind;
  // info 原始文件名
  name?: string;
  // info 平台声明的 MIME
  mimeType?: string;
  // info 下载鉴权头
  headers?: Record<string, string>;
}

// info 摄取结果：图片 / 文件引用或降级文本
export type ChannelIngestedAttachment =
  | { kind: 'image_ref'; relPath: string; sha256: string }
  | { kind: 'file_ref'; relPath: string }
  | { kind: 'text'; text: string };

// info 成功落盘的附件引用
export type ChannelAttachmentRef = Exclude<ChannelIngestedAttachment, { kind: 'text' }>;

// info 摄取依赖（便于单测注入）
export interface ChannelAttachmentIngestorDeps extends ChannelAttachmentFetcherDeps {
  // info 附件目录
  resolveDir?: () => string;
  // info 写入实现
  writeBuffer?: (dir: string, buffer: Buffer, fileName: string) => Promise<string>;
}

// info 允许的图片 MIME
const IMAGE_MIME_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/webp',
  'image/gif',
]);

// info 扩展名 MIME 映射
const EXTENSION_MIME_MAP: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif',
  pdf: 'application/pdf',
  txt: 'text/plain',
  md: 'text/markdown',
  csv: 'text/csv',
  json: 'application/json',
  zip: 'application/zip',
};

// info 归一化 MIME：去除参数并转小写
function normalizeMime(value: string | null | undefined): string {
  return (value ?? '').split(';')[0].trim().toLowerCase();
}

// info 按扩展名推断 MIME
function mimeFromName(name: string | undefined): string {
  if (!name) return '';
  const ext = path.extname(name).slice(1).toLowerCase();
  return EXTENSION_MIME_MAP[ext] ?? '';
}

// info 从 URL / 文件名中提取展示名
function resolveDisplayName(input: ChannelAttachmentInput): string {
  if (input.name?.trim()) return input.name.trim();
  try {
    const base = path.basename(new URL(input.url).pathname);
    return decodeURIComponent(base) || '附件';
  } catch {
    return '附件';
  }
}

// info 构造降级文本
function buildFallback(input: ChannelAttachmentInput): ChannelIngestedAttachment {
  return { kind: 'text', text: `[附件下载失败: ${resolveDisplayName(input)}]` };
}

// info 图片 MIME 白名单校验
function assertImageMime(actual: string, input: ChannelAttachmentInput): string {
  const declared = actual || normalizeMime(input.mimeType) || mimeFromName(input.name);
  if (!IMAGE_MIME_TYPES.has(declared)) {
    throw new Error('图片 MIME 校验失败');
  }
  return declared;
}

// info 文件 MIME 校验：拒绝伪装成附件的 HTML 错误页
function assertFileMime(actual: string, input: ChannelAttachmentInput): string {
  const declared = actual || normalizeMime(input.mimeType) || mimeFromName(input.name);
  if (declared.startsWith('text/html')) {
    const expected = normalizeMime(input.mimeType) || mimeFromName(input.name);
    if (!expected.startsWith('text/html') && !expected.endsWith('html')) {
      throw new Error('文件 MIME 校验失败');
    }
  }
  return declared;
}

/**
 * info 平台附件摄取器
 */
export class ChannelAttachmentIngestor {
  // info 下载器
  private readonly fetcher: ChannelAttachmentFetcher;
  // info 附件目录解析
  private readonly resolveDir: () => string;
  // info 写入实现
  private readonly writeBuffer: (dir: string, buffer: Buffer, fileName: string) => Promise<string>;

  constructor(deps: ChannelAttachmentIngestorDeps = {}) {
    this.fetcher = new ChannelAttachmentFetcher(deps);
    this.resolveDir = deps.resolveDir ?? getYunaAttachmentDir;
    this.writeBuffer = deps.writeBuffer ?? writeYunaAttachmentBuffer;
  }

  // info 摄取单个附件；失败降级为文本
  async ingest(input: ChannelAttachmentInput): Promise<ChannelIngestedAttachment> {
    try {
      const downloaded = await this.fetcher.download(input);
      const mimeType =
        input.kind === 'image'
          ? assertImageMime(downloaded.mimeType, input)
          : assertFileMime(downloaded.mimeType, input);
      const fileName = this.buildFileName(input, downloaded.finalUrl, mimeType);
      const relPath = await this.writeBuffer(this.resolveDir(), downloaded.buffer, fileName);
      if (!relPath) throw new Error('附件写入失败');
      if (input.kind === 'image') {
        const sha256 = createHash('sha256').update(downloaded.buffer).digest('hex');
        return { kind: 'image_ref', relPath, sha256 };
      }
      return { kind: 'file_ref', relPath };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      console.warn(`[ChannelAttachmentIngestor] 附件摄取失败: ${resolveDisplayName(input)} - ${message}`);
      return buildFallback(input);
    }
  }

  // info 摄取全部附件，单个失败不影响其余附件
  async ingestMany(inputs: ChannelAttachmentInput[]): Promise<ChannelIngestedAttachment[]> {
    return Promise.all(inputs.map((input) => this.ingest(input)));
  }

  // info 构造落盘文件名：保留原始名，缺失时按 URL 推断
  private buildFileName(
    input: ChannelAttachmentInput,
    finalUrl: string,
    mimeType: string,
  ): string {
    if (input.name?.trim()) return input.name.trim();
    const fromUrl = resolveDisplayName({ ...input, url: finalUrl });
    if (fromUrl !== '附件' && path.extname(fromUrl)) return fromUrl;
    const ext = mimeType === 'image/png' ? 'png' : mimeType === 'image/jpeg' ? 'jpg' : 'bin';
    return `${input.kind}-${Date.now()}.${ext}`;
  }
}

// info 默认单例
export const channelAttachmentIngestor = new ChannelAttachmentIngestor();
