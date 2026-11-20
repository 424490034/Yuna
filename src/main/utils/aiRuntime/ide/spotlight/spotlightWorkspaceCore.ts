/**
 * Spotlight 工作区候选提供器：基于本地文件系统枚举文件并产出候选。
 * 仅本地读取，不联网；遍历受深度、候选条数与累计字节上限约束。
 */

import type { Dirent, Stats } from 'node:fs';
import { readdir, realpath, stat } from 'node:fs/promises';
import path from 'node:path';

import type { SpotlightCandidate } from './spotlightTypes';
import {
  classifyEntry,
  compareText,
  extendChain,
  isHiddenName,
  resolveLimit,
  resolveScope,
} from './spotlightWorkspaceSupport';

/** 默认忽略名称集合（按名称在任意层级生效） */
export const DEFAULT_SPOTLIGHT_IGNORED_NAMES: readonly string[] = [
  'node_modules',
  '.git',
  'dist',
  'dist-electron',
  'build',
  'release',
  'coverage',
  '.cache',
  '.next',
  '.turbo',
  'target',
  'out',
  '.venv',
  'venv',
  '__pycache__',
];

/** 默认最大遍历深度（scope 下的目录层数） */
export const DEFAULT_SPOTLIGHT_MAX_DEPTH = 8;

/** 默认最大候选条数 */
export const DEFAULT_SPOTLIGHT_MAX_ENTRIES = 2_000;

/** 默认候选累计字节上限 */
export const DEFAULT_SPOTLIGHT_MAX_TOTAL_BYTES = 64 * 1024 * 1024;

/** 符号链接策略 */
export type SpotlightSymlinkPolicy = 'skip' | 'follow';

/** 工作区候选提供选项 */
export interface SpotlightWorkspaceOptions {
  /** 根目录（绝对或相对路径） */
  root: string;
  /** 可选相对作用域（必须位于根目录内） */
  scope?: string;
  /** 忽略名称集合（缺省使用默认集合） */
  ignoreNames?: readonly string[];
  /** 是否纳入点开头的隐藏项 */
  includeHidden?: boolean;
  /** 最大遍历深度（0 表示仅 scope 直属文件） */
  maxDepth?: number;
  /** 最大候选条数 */
  maxEntries?: number;
  /** 候选累计字节上限 */
  maxTotalBytes?: number;
  /** 符号链接策略（缺省 skip） */
  symlinks?: SpotlightSymlinkPolicy;
}

/** 工作区候选停止原因 */
export type SpotlightWorkspaceStopReason = 'none' | 'max-entries' | 'max-total-bytes';

/** 工作区候选提供结果 */
export interface SpotlightWorkspaceResult {
  /** 根目录与 scope 是否可用 */
  available: boolean;
  /** 是否因上限停止 */
  truncated: boolean;
  /** 上限停止原因 */
  stopReason: SpotlightWorkspaceStopReason;
  /** 实际读取到的文件条目数（含未纳入候选者） */
  scanned: number;
  /** 已纳入候选的累计字节 */
  totalBytes: number;
  /** 按相对路径升序排列的候选 */
  candidates: SpotlightCandidate[];
}

/** 待遍历目录任务 */
interface DirTask {
  /** 目录绝对路径 */
  abs: string;
  /** 相对根目录的斜杠路径 */
  rel: string;
  /** 相对 scope 的目录深度 */
  depth: number;
  /** 祖先目录真实路径链（用于阻断链接循环） */
  chain: ReadonlySet<string>;
}

/**
 * 收集工作区候选：真实遍历文件系统并按上限停止。
 * @param options 提供选项
 * @returns 提供结果
 */
export async function collectSpotlightWorkspaceCandidates(
  options: SpotlightWorkspaceOptions,
): Promise<SpotlightWorkspaceResult> {
  const unavailable: SpotlightWorkspaceResult = {
    available: false,
    truncated: false,
    stopReason: 'none',
    scanned: 0,
    totalBytes: 0,
    candidates: [],
  };
  const rawRoot = options.root?.trim() ?? '';
  if (rawRoot === '') {
    return unavailable;
  }
  const rootAbs = path.resolve(rawRoot);
  let rootReal: string;
  try {
    rootReal = await realpath(rootAbs);
  } catch {
    return unavailable;
  }
  const base = await resolveScope(rootAbs, rootReal, options.scope);
  if (!base) {
    return unavailable;
  }
  const ignore = new Set(options.ignoreNames ?? DEFAULT_SPOTLIGHT_IGNORED_NAMES);
  const includeHidden = options.includeHidden === true;
  const maxDepth = resolveLimit(options.maxDepth, DEFAULT_SPOTLIGHT_MAX_DEPTH, 0);
  const maxEntries = resolveLimit(options.maxEntries, DEFAULT_SPOTLIGHT_MAX_ENTRIES, 1);
  const maxTotalBytes = resolveLimit(options.maxTotalBytes, DEFAULT_SPOTLIGHT_MAX_TOTAL_BYTES, 0);
  const followLinks = options.symlinks === 'follow';
  const candidates: SpotlightCandidate[] = [];
  const queue: DirTask[] = [{ abs: base.abs, rel: base.rel, depth: 0, chain: new Set([base.real]) }];
  let truncated = false;
  let stopReason: SpotlightWorkspaceStopReason = 'none';
  let scanned = 0;
  let totalBytes = 0;
  let cursor = 0;

  while (cursor < queue.length && !truncated) {
    const current = queue[cursor]!;
    cursor += 1;
    let entries: Dirent[];
    try {
      entries = await readdir(current.abs, { withFileTypes: true });
    } catch {
      continue;
    }
    entries.sort((left, right) => compareText(left.name, right.name));
    for (const entry of entries) {
      if (truncated) {
        break;
      }
      if (ignore.has(entry.name)) {
        continue;
      }
      if (!includeHidden && isHiddenName(entry.name)) {
        continue;
      }
      const abs = path.join(current.abs, entry.name);
      const rel = current.rel ? `${current.rel}/${entry.name}` : entry.name;
      const classified = await classifyEntry(entry, abs, rootReal, followLinks);
      if (!classified) {
        continue;
      }
      if (classified.kind === 'dir') {
        // info 目录到达深度上限后不再下钻
        if (current.depth >= maxDepth || current.chain.has(classified.realPath)) {
          continue;
        }
        queue.push({
          abs,
          rel,
          depth: current.depth + 1,
          chain: extendChain(current.chain, classified.realPath),
        });
        continue;
      }
      if (classified.kind !== 'file') {
        continue;
      }
      let info: Stats;
      try {
        info = await stat(classified.realPath);
      } catch {
        continue;
      }
      if (!info.isFile()) {
        continue;
      }
      scanned += 1;
      if (candidates.length >= maxEntries) {
        truncated = true;
        stopReason = 'max-entries';
        break;
      }
      if (totalBytes + info.size > maxTotalBytes) {
        truncated = true;
        stopReason = 'max-total-bytes';
        break;
      }
      candidates.push({
        id: rel,
        path: rel,
        name: entry.name,
        signals: { mtimeMs: info.mtimeMs, sizeBytes: info.size },
      });
      totalBytes += info.size;
    }
  }

  candidates.sort((left, right) => compareText(left.path, right.path));
  return { available: true, truncated, stopReason, scanned, totalBytes, candidates };
}
