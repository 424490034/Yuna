/**
 * blobGcService — 会话 blob 存储的 TTL 与孤儿回收服务（AG5）。
 *
 * 职责：按设置中的保留时长清扫过期内容；扫描会话/工件引用，
 * 回收删除会话或附件后不再被任何会话引用的 blob；写保护窗口避免误删在途引用。
 */

import * as fsp from 'node:fs/promises';
import * as path from 'node:path';

import {
  BlobRegistry,
  blobStoreDirForSessionsRoot,
  resolveBlobExternalizationConfig,
  DEFAULT_BLOB_TTL_HOURS,
} from './blobRegistryCore';
import { BlobTtlService, type BlobSweepReport } from './blobTtlCore';
import {
  collectBlobHashesFromText,
  selectOrphanBlobHashes,
  type BlobCandidate,
} from './blobGcCore';

/** 默认写保护窗口（毫秒）：新写入/续期的 blob 不在本轮删除 */
export const DEFAULT_BLOB_GC_GRACE_MS = 5 * 60 * 1000;

/** 定时清扫最小间隔（毫秒） */
export const SCHEDULED_BLOB_CLEANUP_INTERVAL_MS = 10 * 60 * 1000;

/** 可扫描引用的文本类文件扩展名 */
const REFERENCE_TEXT_EXTENSIONS = new Set(['.jsonl', '.json', '.txt', '.md', '.log']);

/** 单文件扫描体积上限（字节，防异常大文件拖慢清理） */
const MAX_REFERENCE_SCAN_BYTES = 32 * 1024 * 1024;

/** blob 存储目录名（扫描时跳过自身） */
const BLOB_DIR_NAME = 'blobs';

/** 孤儿回收入参 */
export interface BlobGcOptions {
  /** 会话存储根（blob 目录为 <root>/blobs） */
  sessionsRoot: string;
  /** 写保护窗口（毫秒） */
  graceMs?: number;
  /** 当前时间（毫秒） */
  now?: number;
}

/** 孤儿回收报告 */
export interface BlobGcReport {
  /** 仍被引用的哈希数 */
  referenced: number;
  /** 存储中的候选 blob 数 */
  candidates: number;
  /** 实际删除数 */
  deleted: number;
  /** 因写保护窗口延迟删除数 */
  deferred: number;
  /** 删除字节数 */
  bytes: number;
  /** 删除失败数 */
  failed: number;
  /** 扫描的会话/工件文件数 */
  scannedFiles: number;
}

/** 清理入参 */
export interface SessionBlobCleanupOptions extends BlobGcOptions {
  /** 保留时长（小时；缺省读当前设置） */
  ttlHours?: number;
}

/** 清理报告 */
export interface SessionBlobCleanupReport {
  /** TTL 清扫报告 */
  ttl: BlobSweepReport;
  /** 孤儿回收报告 */
  orphan: BlobGcReport;
}

/** 空孤儿报告 */
function emptyBlobGcReport(): BlobGcReport {
  return {
    referenced: 0,
    candidates: 0,
    deleted: 0,
    deferred: 0,
    bytes: 0,
    failed: 0,
    scannedFiles: 0,
  };
}

/** 判定是否可扫描引用文本（按扩展名 + 体积） */
function isReferenceTextFile(name: string, size: number): boolean {
  return REFERENCE_TEXT_EXTENSIONS.has(path.extname(name).toLowerCase()) && size <= MAX_REFERENCE_SCAN_BYTES;
}

/**
 * 递归收集会话根内的 blob 引用（跳过 blob 存储目录自身）。
 * @param sessionsRoot 会话存储根
 * @param referenced 引用集合（累加）
 * @returns 扫描文件数
 */
async function collectReferences(
  sessionsRoot: string,
  referenced: Set<string>,
): Promise<number> {
  let scannedFiles = 0;
  const walk = async (dir: string, isRoot: boolean): Promise<void> => {
    let entries;
    try {
      entries = await fsp.readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (isRoot && entry.isDirectory() && entry.name === BLOB_DIR_NAME) {
        continue;
      }
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        await walk(full, false);
        continue;
      }
      if (!entry.isFile()) {
        continue;
      }
      let stat;
      try {
        stat = await fsp.stat(full);
      } catch {
        continue;
      }
      if (!isReferenceTextFile(entry.name, stat.size)) {
        continue;
      }
      try {
        collectBlobHashesFromText(await fsp.readFile(full, 'utf8'), referenced);
        scannedFiles += 1;
      } catch {
        // info 读取失败跳过该文件，不影响其余引用收集
      }
    }
  };
  await walk(sessionsRoot, true);
  return scannedFiles;
}

/**
 * 删除单个孤儿候选（先改名再判定，避免与并发写入/续期竞争）。
 * @returns 删除字节数；延迟或失败返回 0
 */
async function deleteCandidate(
  dir: string,
  hash: string,
  cutoff: number,
  report: BlobGcReport,
): Promise<void> {
  const canonical = path.join(dir, hash);
  const staging = path.join(dir, `.${hash}.${process.pid}.gc.tmp`);
  try {
    await fsp.rename(canonical, staging);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
      report.failed += 1;
    }
    return;
  }
  let stat;
  try {
    stat = await fsp.stat(staging);
  } catch {
    return;
  }
  // info 改名后发现被续期：放回原位，下一轮再判定
  if (stat.mtimeMs > cutoff) {
    try {
      await fsp.rename(staging, canonical);
    } catch {
      // info 并发写入已重建同名 blob：丢弃暂存副本即可
      await fsp.rm(staging, { force: true });
    }
    report.deferred += 1;
    return;
  }
  try {
    await fsp.rm(staging, { force: true });
    report.deleted += 1;
    report.bytes += stat.size;
  } catch {
    report.failed += 1;
  }
}

/**
 * 回收会话根中不再被引用的 blob。
 * @param options 回收入参
 * @returns 回收报告
 */
export async function collectSessionBlobOrphans(
  options: BlobGcOptions,
): Promise<BlobGcReport> {
  const report = emptyBlobGcReport();
  if (!options.sessionsRoot) {
    return report;
  }
  const now = options.now ?? Date.now();
  const graceMs = Math.max(0, options.graceMs ?? DEFAULT_BLOB_GC_GRACE_MS);
  const dir = blobStoreDirForSessionsRoot(options.sessionsRoot);
  const registry = new BlobRegistry({ dir });
  const referenced = new Set<string>();
  report.scannedFiles = await collectReferences(options.sessionsRoot, referenced);
  report.referenced = referenced.size;
  const hashes = registry.listHashes();
  report.candidates = hashes.length;
  const candidates: BlobCandidate[] = [];
  for (const hash of hashes) {
    const mtimeMs = registry.mtimeOf(hash);
    if (mtimeMs !== null) {
      candidates.push({ hash, mtimeMs });
    }
  }
  const orphans = selectOrphanBlobHashes({ referenced, candidates, now, graceMs });
  const cutoff = now - graceMs;
  // info 写保护窗口内的未引用 blob 计入延迟，便于观测回收节奏
  for (const candidate of candidates) {
    if (!referenced.has(candidate.hash) && candidate.mtimeMs > cutoff) {
      report.deferred += 1;
    }
  }
  for (const hash of orphans) {
    await deleteCandidate(dir, hash, cutoff, report);
  }
  return report;
}

/**
 * 执行一次完整清理：TTL 过期清扫 + 孤儿回收。
 * @param options 清理入参
 * @returns 清理报告
 */
export async function cleanupSessionBlobStore(
  options: SessionBlobCleanupOptions,
): Promise<SessionBlobCleanupReport> {
  if (!options.sessionsRoot) {
    return { ttl: { scanned: 0, deleted: 0, failed: 0 }, orphan: emptyBlobGcReport() };
  }
  const ttlHours =
    typeof options.ttlHours === 'number' && options.ttlHours > 0
      ? options.ttlHours
      : resolveBlobExternalizationConfig().ttlHours || DEFAULT_BLOB_TTL_HOURS;
  const registry = new BlobRegistry({ dir: blobStoreDirForSessionsRoot(options.sessionsRoot) });
  const ttl = new BlobTtlService({
    registry,
    ttlMs: ttlHours * 60 * 60 * 1000,
    ...(options.now !== undefined ? { now: () => options.now as number } : {}),
  }).sweep();
  const orphan = await collectSessionBlobOrphans(options);
  return { ttl, orphan };
}

/** 最近一次调度时间（按会话根） */
const lastScheduledAt = new Map<string, number>();

/** 在途清理会话根 */
const runningSessionsRoots = new Set<string>();

/** 在途期间请求的强制重跑（删除会话后立即回收） */
const pendingForcedRuns = new Set<string>();

/**
 * 调度一次异步清理（失败静默，不阻塞会话主流程）。
 * @param sessionsRoot 会话存储根
 * @param options 调度选项（force 跳过最小间隔）
 */
export function scheduleSessionBlobCleanup(
  sessionsRoot: string,
  options?: { force?: boolean; ttlHours?: number; graceMs?: number },
): void {
  if (!sessionsRoot) {
    return;
  }
  const key = path.resolve(sessionsRoot);
  const now = Date.now();
  const lastAt = lastScheduledAt.get(key) ?? 0;
  if (options?.force !== true && now - lastAt < SCHEDULED_BLOB_CLEANUP_INTERVAL_MS) {
    return;
  }
  if (runningSessionsRoots.has(key)) {
    // info 在途清扫可能早于会话文件删除完成：强制请求排队，结束后立即重跑
    if (options?.force === true) {
      pendingForcedRuns.add(key);
    }
    return;
  }
  runningSessionsRoots.add(key);
  lastScheduledAt.set(key, now);
  void cleanupSessionBlobStore({
    sessionsRoot: key,
    ...(options?.ttlHours !== undefined ? { ttlHours: options.ttlHours } : {}),
    ...(options?.graceMs !== undefined ? { graceMs: options.graceMs } : {}),
  })
    .catch(() => undefined)
    .finally(() => {
      runningSessionsRoots.delete(key);
      if (pendingForcedRuns.delete(key)) {
        scheduleSessionBlobCleanup(key, { ...options, force: true });
      }
    });
}

/** 重置调度状态（测试用） */
export function resetBlobCleanupSchedulerForTest(): void {
  lastScheduledAt.clear();
  runningSessionsRoots.clear();
  pendingForcedRuns.clear();
}

/**
 * 等待在途清理结束（测试用，避免跨用例并发清扫干扰）
 * @param timeoutMs 等待上限
 */
export async function waitForBlobCleanupIdleForTest(timeoutMs = 10000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (runningSessionsRoots.size > 0) {
    if (Date.now() > deadline) {
      throw new Error('blob 清理等待超时');
    }
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
}
