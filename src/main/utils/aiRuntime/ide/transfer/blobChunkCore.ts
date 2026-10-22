/**
 * 大文件分片外传内核
 *
 * 口径：
 * - 只做分片规划、并发窗口、断点续传与完整性校验，不发起网络请求；
 * - 分片大小按总大小分档，避免超大文件产生海量小分片；
 * - 进度以「已确认分片」为准，失败分片可重排进下一批。
 */

/** 分片描述 */
export interface BlobChunk {
  /** 分片序号（从 0 开始） */
  index: number;
  /** 起始偏移 */
  offset: number;
  /** 分片字节数 */
  length: number;
}

/** 上传进度 */
export interface BlobUploadProgress {
  /** 取下一批待传分片 */
  nextBatch(limit?: number): BlobChunk[];
  /** 标记分片成功 */
  markDone(index: number): void;
  /** 标记分片失败（可重试） */
  markFailed(index: number): void;
  /** 是否全部完成 */
  complete(): boolean;
  /** 待传分片序号（含失败重排） */
  missing(): number[];
  /** 已确认字节数 */
  uploadedBytes(): number;
  /** 百分比（0~100，保留整数） */
  percent(): number;
}

/** 分片上限 */
export const MAX_CHUNK_BYTES = 8 * 1024 * 1024;

/** 分片下限 */
export const MIN_CHUNK_BYTES = 256 * 1024;

/**
 * 选择分片大小
 *
 * @param totalBytes 总字节数
 * @returns 分片字节数
 */
export function chooseChunkSize(totalBytes: number): number {
  if (!Number.isFinite(totalBytes) || totalBytes <= 0) return MIN_CHUNK_BYTES;
  if (totalBytes <= 4 * 1024 * 1024) return MIN_CHUNK_BYTES;
  if (totalBytes <= 64 * 1024 * 1024) return 1024 * 1024;
  if (totalBytes <= 1024 * 1024 * 1024) return 4 * 1024 * 1024;
  return MAX_CHUNK_BYTES;
}

/**
 * 规划分片
 *
 * @param totalBytes 总字节数
 * @param chunkSize 分片字节数（缺省按大小分档）
 * @returns 分片列表
 */
export function planChunks(totalBytes: number, chunkSize?: number): BlobChunk[] {
  if (!Number.isInteger(totalBytes) || totalBytes < 0) throw new Error('总字节数必须为非负整数');
  if (totalBytes === 0) return [];
  const size = Math.max(MIN_CHUNK_BYTES, Math.min(MAX_CHUNK_BYTES, chunkSize ?? chooseChunkSize(totalBytes)));
  const chunks: BlobChunk[] = [];
  for (let offset = 0, index = 0; offset < totalBytes; index += 1) {
    const length = Math.min(size, totalBytes - offset);
    chunks.push({ index, offset, length });
    offset += length;
  }
  return chunks;
}

/**
 * 由已收到分片推导剩余分片
 *
 * @param chunks 全部分片
 * @param received 已确认分片序号
 * @returns 待传分片
 */
export function remainingChunks(chunks: readonly BlobChunk[], received: readonly number[]): BlobChunk[] {
  const done = new Set(received);
  return chunks.filter((chunk) => !done.has(chunk.index));
}

/**
 * 创建上传进度
 *
 * @param chunks 全部分片
 * @param maxConcurrent 并发窗口
 * @returns 进度
 */
export function createBlobProgress(chunks: readonly BlobChunk[], maxConcurrent = 3): BlobUploadProgress {
  const done = new Set<number>();
  const failed = new Set<number>();
  const inflight = new Set<number>();
  const window = Math.max(1, maxConcurrent);
  const totalBytes = chunks.reduce((sum, chunk) => sum + chunk.length, 0);
  const sizes = new Map(chunks.map((chunk) => [chunk.index, chunk.length]));

  /** 是否全部确认 */
  const complete = (): boolean => chunks.every((chunk) => done.has(chunk.index));

  /** 已确认字节 */
  const uploadedBytes = (): number => {
    let sum = 0;
    for (const index of done) sum += sizes.get(index) ?? 0;
    return sum;
  };

  /** 取下一批 */
  const nextBatch = (limit = window): BlobChunk[] => {
    if (limit <= 0) return [];
    const batch: BlobChunk[] = [];
    for (const chunk of chunks) {
      if (batch.length >= limit) break;
      if (done.has(chunk.index) || inflight.has(chunk.index)) continue;
      inflight.add(chunk.index);
      batch.push(chunk);
    }
    return batch;
  };

  /** 标记成功 */
  const markDone = (index: number): void => {
    inflight.delete(index);
    failed.delete(index);
    done.add(index);
  };

  /** 标记失败 */
  const markFailed = (index: number): void => {
    inflight.delete(index);
    if (!done.has(index)) failed.add(index);
  };

  /** 待传分片 */
  const missing = (): number[] => chunks.filter((chunk) => !done.has(chunk.index)).map((chunk) => chunk.index);

  return {
    nextBatch,
    markDone,
    markFailed,
    complete,
    missing,
    uploadedBytes,
    percent: () => {
      if (totalBytes === 0) return 100;
      return Math.min(100, Math.floor((uploadedBytes() / totalBytes) * 100));
    },
  };
}

/**
 * 校验摘要
 *
 * @param actual 实际摘要（hex）
 * @param expected 期望摘要（hex）
 * @returns 是否一致
 */
export function verifyDigest(actual: string, expected: string): boolean {
  const left = actual.trim().toLowerCase();
  const right = expected.trim().toLowerCase();
  if (left.length === 0 || left.length !== right.length) return false;
  if (left.length !== 40 && left.length !== 64 && left.length !== 32) return false;
  return /^[0-9a-f]+$/.test(left) && left === right;
}
