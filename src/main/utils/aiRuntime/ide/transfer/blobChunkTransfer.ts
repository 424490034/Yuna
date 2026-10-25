/**
 * 大文件分片复制适配器
 *
 * 口径：
 * - 规划分片、并发窗口、断点续传与摘要校验统一复用 blobChunkCore；
 * - 复制按「已确认分片」推进，支持目标文件已存在的断点续传；
 * - 复制完成后对源/目标做 sha256 校验，不一致时删除目标并抛错。
 */

import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import fs from 'node:fs/promises';

import {
  createBlobProgress,
  planChunks,
  verifyDigest,
  type BlobChunk,
} from './blobChunkCore';

/** 分片复制进度 */
export interface CopyProgress {
  /** 已确认字节 */
  copiedBytes: number;
  /** 总字节 */
  totalBytes: number;
  /** 百分比（0~100） */
  percent: number;
  /** 当前阶段 */
  phase: 'copy' | 'verify';
}

/** 分片复制结果 */
export interface CopyResult {
  /** 文件字节数 */
  bytes: number;
  /** 内容 sha256 */
  sha256: string;
}

/** 分片复制入参 */
export interface CopyFileChunkedOptions {
  /** 分片大小（缺省按文件大小分档） */
  chunkSize?: number;
  /** 进度回调 */
  onProgress?: (progress: CopyProgress) => void;
}

/** 计算文件 sha256（流式读取，避免整文件入内存） */
async function sha256File(file: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const hash = createHash('sha256');
    createReadStream(file)
      .on('data', (chunk) => hash.update(chunk))
      .on('error', reject)
      .on('end', () => resolve(hash.digest('hex')));
  });
}

/** 读取已存在目标文件中可复用的分片（仅整片覆盖才算已传） */
function receivedFromExisting(chunks: readonly BlobChunk[], existingBytes: number): number[] {
  const received: number[] = [];
  for (const chunk of chunks) {
    if (chunk.offset + chunk.length <= existingBytes) {
      received.push(chunk.index);
    }
  }
  return received;
}

/** 读取一片源文件数据 */
async function readChunk(file: string, chunk: BlobChunk): Promise<Buffer> {
  const handle = await fs.open(file, 'r');
  try {
    const buffer = Buffer.alloc(chunk.length);
    const { bytesRead } = await handle.read(buffer, 0, chunk.length, chunk.offset);
    if (bytesRead !== chunk.length) {
      throw new Error(`分片读取长度不符: ${chunk.index}`);
    }
    return buffer;
  } finally {
    await handle.close();
  }
}

/**
 * 分片复制文件（支持断点续传 + 完整性校验）。
 *
 * @param source 源文件绝对路径
 * @param target 目标文件绝对路径
 * @param options 分片与进度选项
 * @returns 文件字节数与 sha256
 */
export async function copyFileChunked(
  source: string,
  target: string,
  options: CopyFileChunkedOptions = {},
): Promise<CopyResult> {
  const stat = await fs.stat(source);
  const totalBytes = stat.size;
  const chunks = planChunks(totalBytes, options.chunkSize);
  const progress = createBlobProgress(chunks, 2);
  const report = (phase: CopyProgress['phase']): void => {
    options.onProgress?.({
      copiedBytes: progress.uploadedBytes(),
      totalBytes,
      percent: progress.percent(),
      phase,
    });
  };

  let existingBytes = 0;
  try {
    const targetStat = await fs.stat(target);
    existingBytes = targetStat.size > totalBytes ? 0 : targetStat.size;
  } catch {
    existingBytes = 0;
  }
  // info 目标仅复用整片覆盖部分：残片截断后从分片边界续传
  const received = receivedFromExisting(chunks, existingBytes);
  const resumeBytes = received.length > 0 ? chunks[received.length - 1].offset + chunks[received.length - 1].length : 0;
  for (const index of received) {
    progress.markDone(index);
  }
  const handle = await fs.open(target, resumeBytes > 0 ? 'r+' : 'w');
  try {
    if (resumeBytes > 0) {
      await handle.truncate(resumeBytes);
    }
    if (totalBytes > 0) {
      report('copy');
    }
    for (;;) {
      const batch = progress.nextBatch();
      if (batch.length === 0) {
        break;
      }
      for (const chunk of batch) {
        const buffer = await readChunk(source, chunk);
        await handle.write(buffer, 0, buffer.length, chunk.offset);
        progress.markDone(chunk.index);
        report('copy');
      }
    }
  } catch (error) {
    await handle.close();
    await fs.rm(target, { force: true });
    throw error;
  }
  await handle.close();

  if (progress.missing().length > 0) {
    await fs.rm(target, { force: true });
    throw new Error('分片复制未完成');
  }
  report('verify');
  const expected = await sha256File(source);
  const actual = await sha256File(target);
  if (!verifyDigest(actual, expected)) {
    await fs.rm(target, { force: true });
    throw new Error('文件完整性校验失败');
  }
  report('copy');
  return { bytes: totalBytes, sha256: actual };
}
