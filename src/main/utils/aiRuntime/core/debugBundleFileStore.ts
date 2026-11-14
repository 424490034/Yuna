/**
 * 调试包文件落盘
 *
 * 口径：
 * - 只清理本模块命名的文件（线程 id + 13 位时间戳）；
 * - 写入前先按保留时长与文件数清理，并预留新包槽位；
 * - 序列化或写入失败时降级为最小包，仍失败则返回空路径且不抛错。
 */

import { mkdir, readdir, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { serializeDebugBundle, type DebugBundle } from './debugBundleCore';
import {
  buildDegradedDebugBundle,
  resolveDebugBundleLimits,
  trimDebugBundleForSize,
  type DebugBundleLimits,
} from './debugBundleStoreCore';

/** 本模块生成的调试包文件名（线程 id + 13 位时间戳） */
const DEBUG_BUNDLE_FILE_RE = /-\d{10,}\.json$/;

/** 清理输入 */
export interface PruneDebugBundlesInput {
  /** 调试包目录 */
  dir: string;
  /** 落盘上限 */
  limits: DebugBundleLimits;
  /** 当前时间（毫秒） */
  now?: () => number;
  /** 待写入新包预留的槽位（默认 1） */
  reserveSlots?: number;
}

/**
 * 清理超期与超量的调试包
 *
 * @param input 目录、上限与当前时间
 * @returns 删除文件数
 */
export async function pruneDebugBundles(input: PruneDebugBundlesInput): Promise<number> {
  const now = input.now ?? Date.now;
  const reserveSlots = Math.max(0, input.reserveSlots ?? 1);
  let entries;
  try {
    entries = await readdir(input.dir, { withFileTypes: true });
  } catch {
    return 0;
  }
  const files: Array<{ filePath: string; mtimeMs: number }> = [];
  for (const entry of entries) {
    if (!entry.isFile() || !DEBUG_BUNDLE_FILE_RE.test(entry.name)) {
      continue;
    }
    const filePath = path.join(input.dir, entry.name);
    try {
      const info = await stat(filePath);
      files.push({ filePath, mtimeMs: info.mtimeMs });
    } catch {
      // info 列目录与 stat 之间被删除，跳过即可
    }
  }
  files.sort((left, right) => right.mtimeMs - left.mtimeMs);
  const keepLimit = Math.max(0, input.limits.maxFiles - reserveSlots);
  const cutoff = now() - input.limits.maxAgeMs;
  let removed = 0;
  for (let index = 0; index < files.length; index += 1) {
    const file = files[index];
    const overAge = file.mtimeMs < cutoff;
    const overCount = index >= keepLimit;
    if (!overAge && !overCount) {
      continue;
    }
    try {
      await rm(file.filePath, { force: true });
      removed += 1;
    } catch {
      // info 删除失败不阻断新包写入
    }
  }
  return removed;
}

/** 写盘输入 */
export interface WriteDebugBundleInput {
  /** 目标目录 */
  dir: string;
  /** 会话 id（用于文件名） */
  threadId: string;
  /** 调试包 */
  bundle: DebugBundle;
  /** 落盘上限（缺省读环境变量） */
  limits?: DebugBundleLimits;
  /** 当前时间 */
  now?: () => number;
  /** 序列化函数（便于测试注入失败） */
  serialize?: (bundle: DebugBundle) => string;
}

/** 写盘结论 */
export interface WriteDebugBundleResult {
  /** 落盘路径（完全失败为 null） */
  path: string | null;
  /** 是否发生裁剪 */
  trimmed: boolean;
  /** 是否降级 */
  degraded: boolean;
}

/** 线程 id 安全化为文件名（剥离路径分隔与首部点号） */
export function debugBundleFileStem(threadId: string): string {
  const safe = threadId
    .replace(/[^A-Za-z0-9._-]+/g, '_')
    .replace(/^[._]+/, '')
    .slice(0, 80);
  return safe || 'thread';
}

/**
 * 写盘：裁剪、清理、写入；失败时降级为最小包
 *
 * @param input 目录、线程 id、调试包与可选依赖
 * @returns 写盘结论（不抛错）
 */
export async function writeDebugBundleToDir(input: WriteDebugBundleInput): Promise<WriteDebugBundleResult> {
  const now = input.now ?? Date.now;
  const limits = input.limits ?? resolveDebugBundleLimits();
  const serialize = input.serialize ?? serializeDebugBundle;
  const filePath = path.join(input.dir, `${debugBundleFileStem(input.threadId)}-${now()}.json`);
  try {
    await mkdir(input.dir, { recursive: true });
    await pruneDebugBundles({ dir: input.dir, limits, now, reserveSlots: 1 });
    const trimmed = trimDebugBundleForSize({ bundle: input.bundle, maxBytes: limits.maxBytes, serialize });
    await writeFile(filePath, serialize(trimmed.bundle), 'utf8');
    return { path: filePath, trimmed: trimmed.trimmed, degraded: false };
  } catch {
    try {
      const degraded = buildDegradedDebugBundle({ reason: 'bundle-failed', now });
      await writeFile(filePath, serialize(degraded), 'utf8');
      return { path: filePath, trimmed: false, degraded: true };
    } catch {
      return { path: null, trimmed: false, degraded: true };
    }
  }
}
