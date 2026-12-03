// info MCP 媒体 blob 落盘纯核心：把 base64 媒体写入会话产物目录并返回可读路径
// info 无目录或写失败时只返回字节数，不失败工具调用

import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { McpMediaSaveResult } from './dataPlane/types';

// info mime → 扩展名映射
const MIME_EXTENSIONS: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/gif': 'gif',
  'image/webp': 'webp',
  'image/svg+xml': 'svg',
  'image/tiff': 'tiff',
  'audio/wav': 'wav',
  'audio/wave': 'wav',
  'audio/mpeg': 'mp3',
  'audio/ogg': 'ogg',
  'audio/webm': 'webm',
  'audio/mp4': 'm4a',
  'application/pdf': 'pdf',
  'application/octet-stream': 'bin',
};

// info 推导扩展名，未知回退 bin
export function mimeExtension(mimeType?: string): string {
  if (!mimeType) return 'bin';
  const normalized = mimeType.split(';', 1)[0]?.trim().toLowerCase() ?? '';
  return MIME_EXTENSIONS[normalized] ?? 'bin';
}

// info 按 base64 文本长度估算解码后字节数
export function base64ByteLength(data: string): number {
  const normalized = data.replace(/\s+/g, '');
  if (normalized.length === 0) return 0;
  const padding = normalized.endsWith('==') ? 2 : normalized.endsWith('=') ? 1 : 0;
  return Math.floor((normalized.length * 3) / 4) - padding;
}

// info 生成稳定文件名：内容与 uri 共同决定哈希，避免同名覆盖
export function mediaFileName(data: string, mimeType?: string, uri?: string): string {
  const hash = createHash('sha256')
    .update(uri ?? '')
    .update('\u0000')
    .update(data)
    .digest('hex')
    .slice(0, 16);
  return `${hash}.${mimeExtension(mimeType)}`;
}

// info 落盘入参
export interface SaveMediaBlobInput {
  data: string;
  mimeType?: string;
  uri?: string;
  artifactsDir?: string;
}

// info base64 媒体写入产物目录
export async function saveMediaBlob(input: SaveMediaBlobInput): Promise<McpMediaSaveResult> {
  const bytes = base64ByteLength(input.data);
  if (!input.artifactsDir) return { bytes };
  try {
    await mkdir(input.artifactsDir, { recursive: true });
    const savedPath = path.join(input.artifactsDir, mediaFileName(input.data, input.mimeType, input.uri));
    await writeFile(savedPath, Buffer.from(input.data, 'base64'));
    return { savedPath, bytes };
  } catch {
    // info 写失败仅丢失落盘能力，不失败工具调用
    return { bytes };
  }
}
