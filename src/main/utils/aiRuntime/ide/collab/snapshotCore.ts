/**
 * 会话快照分块、摘要校验与 guest 端重组。
 * host 加入时先发送分块快照，摘要不匹配的块由 guest 请求重发。
 */
import { createHash } from 'node:crypto';
import { estimateJsonBytes } from './queueCore';
import {
  COLLAB_MAX_CHUNK_ENTRIES,
  collabFail,
  collabOk,
  type CollabEntry,
  type CollabResult,
  type CollabSnapshotChunk,
} from './types';

/** 默认单块条目数 */
export const DEFAULT_SNAPSHOT_CHUNK_SIZE = 100;

/** 默认单块字节预算（远低于单帧上限，给密封与信封留出余量） */
export const DEFAULT_SNAPSHOT_CHUNK_BYTES = 512 * 1024;

/** 计算条目的 sha256 十六进制摘要 */
export function entriesDigest(entries: readonly CollabEntry[]): string {
  return createHash('sha256').update(JSON.stringify(entries), 'utf8').digest('hex');
}

/** 计算一组条目的快照摘要（供 welcome 与最终校验共用） */
export function snapshotDigest(entries: readonly CollabEntry[]): string {
  return entriesDigest(entries);
}

/** 估算一个快照块序列化后的字节数（含块字段与摘要开销） */
function estimateChunkBytes(entries: readonly CollabEntry[]): number {
  return estimateJsonBytes({
    chunkIndex: 0,
    chunkCount: 1,
    entries,
    digest: '0'.repeat(64),
    final: true,
  });
}

/** 把会话条目切分为快照块（同时受条目数与字节预算约束；空会话返回单个空块） */
export function buildSnapshotChunks(
  entries: readonly CollabEntry[],
  chunkSize = DEFAULT_SNAPSHOT_CHUNK_SIZE,
  maxChunkBytes = DEFAULT_SNAPSHOT_CHUNK_BYTES,
): CollabSnapshotChunk[] {
  const size = Math.min(Math.max(1, Math.floor(chunkSize)), COLLAB_MAX_CHUNK_ENTRIES);
  const budget =
    Number.isFinite(maxChunkBytes) && maxChunkBytes > 0
      ? Math.floor(maxChunkBytes)
      : DEFAULT_SNAPSHOT_CHUNK_BYTES;
  if (entries.length === 0) {
    const empty: CollabEntry[] = [];
    return [{ chunkIndex: 0, chunkCount: 1, entries: empty, digest: entriesDigest(empty), final: true }];
  }
  // info 先按条目数与字节预算打包；单条超预算时独立成块，避免丢条目
  const slices: CollabEntry[][] = [];
  let current: CollabEntry[] = [];
  for (const entry of entries) {
    const candidate = [...current, entry];
    const overCount = candidate.length > size;
    const overBytes = current.length > 0 && estimateChunkBytes(candidate) > budget;
    if (current.length > 0 && (overCount || overBytes)) {
      slices.push(current);
      current = [entry];
      continue;
    }
    current = candidate;
  }
  if (current.length > 0) {
    slices.push(current);
  }
  const chunkCount = slices.length;
  return slices.map((slice, index) => ({
    chunkIndex: index,
    chunkCount,
    entries: slice,
    digest: entriesDigest(slice),
    final: index === chunkCount - 1,
  }));
}

/** 校验单个快照块摘要 */
export function verifySnapshotChunk(chunk: CollabSnapshotChunk): boolean {
  return entriesDigest(chunk.entries) === chunk.digest;
}

/** guest 端快照接收结果 */
export type SnapshotAcceptResult =
  | {
      /** 校验通过 */
      ok: true;
      /** 是否已收齐 */
      complete: boolean;
      /** 已收块数 */
      received: number;
      /** 总块数（未知时为 null） */
      total: number | null;
      /** 收齐后的条目 */
      entries?: CollabEntry[];
      /** 收齐后的摘要 */
      digest?: string;
    }
  | {
      /** 校验失败 */
      ok: false;
      /** 需要重发的块序号 */
      retryIndex: number;
      /** 失败原因 */
      message: string;
    };

/** guest 端分块快照接收器（支持乱序、重复覆盖与摘要重试） */
export class SnapshotReceiver {
  private total: number | null;
  private expectedDigest: string | null;
  private readonly chunks = new Map<number, CollabSnapshotChunk>();

  constructor(options?: { total?: number; expectedDigest?: string }) {
    this.total = options?.total !== undefined && options.total > 0 ? options.total : null;
    this.expectedDigest = options?.expectedDigest ?? null;
  }

  /** 接收一个块；摘要不匹配时返回需要重发的块序号 */
  accept(chunk: CollabSnapshotChunk): SnapshotAcceptResult {
    if (chunk.chunkIndex < 0 || chunk.chunkCount < 1 || chunk.chunkIndex >= chunk.chunkCount) {
      return { ok: false, retryIndex: chunk.chunkIndex, message: '块序号非法' };
    }
    if (this.total !== null && chunk.chunkCount !== this.total) {
      return { ok: false, retryIndex: chunk.chunkIndex, message: '块总数不一致' };
    }
    if (!verifySnapshotChunk(chunk)) {
      return { ok: false, retryIndex: chunk.chunkIndex, message: '快照摘要不匹配' };
    }
    this.total = chunk.chunkCount;
    this.chunks.set(chunk.chunkIndex, chunk);
    const received = this.chunks.size;
    if (received < (this.total ?? Number.POSITIVE_INFINITY)) {
      return { ok: true, complete: false, received, total: this.total };
    }
    const entries: CollabEntry[] = [];
    for (let index = 0; index < (this.total ?? 0); index += 1) {
      const part = this.chunks.get(index);
      if (!part) {
        return { ok: true, complete: false, received, total: this.total };
      }
      entries.push(...part.entries);
    }
    const digest = entriesDigest(entries);
    if (this.expectedDigest !== null && digest !== this.expectedDigest) {
      this.chunks.clear();
      return { ok: false, retryIndex: 0, message: '整体快照摘要不匹配' };
    }
    return { ok: true, complete: true, received, total: this.total, entries, digest };
  }

  /** 已收块数 */
  get received(): number {
    return this.chunks.size;
  }

  /** 已知总块数 */
  get totalChunks(): number | null {
    return this.total;
  }

  /** 设置期望的整体摘要（welcome 先到时调用） */
  expectDigest(digest: string): void {
    this.expectedDigest = digest;
  }

  /** 重置接收器（重连/换房时调用） */
  reset(): void {
    this.chunks.clear();
    this.total = null;
    this.expectedDigest = null;
  }
}

/** 按块序号组装快照并校验整体摘要 */
export function assembleSnapshotChunks(
  chunks: readonly CollabSnapshotChunk[],
  expectedDigest?: string,
): CollabResult<CollabEntry[]> {
  if (chunks.length === 0) {
    return collabFail('invalid-field', '没有可组装的快照块');
  }
  const total = chunks[0]?.chunkCount ?? 0;
  if (total < 1 || chunks.length !== total) {
    return collabFail('invalid-field', '快照块数量不完整');
  }
  const ordered = [...chunks].sort((a, b) => a.chunkIndex - b.chunkIndex);
  const entries: CollabEntry[] = [];
  for (const chunk of ordered) {
    if (!verifySnapshotChunk(chunk)) {
      return collabFail('invalid-field', `快照块 ${chunk.chunkIndex} 摘要不匹配`);
    }
    entries.push(...chunk.entries);
  }
  if (expectedDigest !== undefined && entriesDigest(entries) !== expectedDigest) {
    return collabFail('invalid-field', '整体快照摘要不匹配');
  }
  return collabOk(entries);
}
