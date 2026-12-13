/**
 * 外部会话 zstd 解压辅助
 *
 * 口径：
 * - 运行时提供 node:zlib 的 zstd 能力时解压，否则抛出可读错误由调用方降级；
 * - 非 .zst 文本原样按 UTF-8 读取。
 */

import * as fs from 'node:fs/promises';

/** zlib 模块中本模块使用的 zstd 能力 */
interface ZstdModule {
  /** zstd 解压 */
  zstdDecompressSync?: (data: Buffer) => Buffer;
}

/** 解压 zstd 字节 */
export async function decompressZstd(data: Buffer): Promise<Buffer> {
  const module = (await import('node:zlib').catch(() => undefined)) as ZstdModule | undefined;
  const decompress = module?.zstdDecompressSync;
  if (typeof decompress !== 'function') {
    throw new Error('当前运行时不支持 zstd 解压');
  }
  return decompress(data);
}

/** 读取转录文本（.zst 自动解压） */
export async function readTranscriptText(file: string): Promise<string> {
  const data = await fs.readFile(file);
  if (!file.endsWith('.zst')) {
    return data.toString('utf8');
  }
  return (await decompressZstd(data)).toString('utf8');
}
