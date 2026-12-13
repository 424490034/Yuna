/**
 * 外部会话文件读取辅助
 *
 * 口径：
 * - 列表只读取有界前缀，避免整文件解析；
 * - 转录文件兼容 JSONL 与 zstd 压缩的 .jsonl.zst；
 * - 递归收集有深度上限，越界或不可读目录按空集合处理。
 */

import * as fs from 'node:fs/promises';
import path from 'node:path';

import { readTranscriptText } from './foreignSessionZstdCore';

/** 有界前缀字节数 */
export const PREFIX_BYTES = 64 * 1024;

/** 判断是否为可读的外部会话转录文件（含 zstd 压缩） */
export function isTranscriptFile(name: string): boolean {
  return name.endsWith('.jsonl') || name.endsWith('.jsonl.zst');
}

/** 去掉转录文件后缀得到会话 id */
export function transcriptId(file: string): string {
  return path.basename(file).replace(/\.jsonl(\.zst)?$/, '');
}

/** 递归收集 JSONL 文件 */
export async function collectJsonlFiles(directory: string, depth = 0): Promise<string[]> {
  if (depth > 6) {
    return [];
  }
  const entries = await fs.readdir(directory, { withFileTypes: true }).catch(() => []);
  const files: string[] = [];
  for (const entry of entries) {
    const child = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      files.push(...(await collectJsonlFiles(child, depth + 1)));
    } else if (entry.isFile() && isTranscriptFile(entry.name)) {
      files.push(child);
    }
  }
  return files;
}

/** 读取文件有界前缀 */
export async function readForeignPrefix(file: string): Promise<string> {
  const handle = await fs.open(file, 'r');
  try {
    const buffer = Buffer.alloc(PREFIX_BYTES);
    const { bytesRead } = await handle.read(buffer, 0, PREFIX_BYTES, 0);
    return buffer.subarray(0, bytesRead).toString('utf8');
  } finally {
    await handle.close();
  }
}

/** 读取 Codex 转录有界前缀（.zst 先解压再截断） */
export async function readCodexPrefix(file: string): Promise<string> {
  if (!file.endsWith('.zst')) {
    return readForeignPrefix(file);
  }
  const text = await readTranscriptText(file);
  return text.slice(0, PREFIX_BYTES);
}
