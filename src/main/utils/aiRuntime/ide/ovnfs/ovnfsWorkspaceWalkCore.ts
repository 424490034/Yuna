/**
 * OVNFS 工作区有界遍历核心
 *
 * 职责：以确定性顺序遍历真实目录，按忽略列表、隐藏文件策略、符号链接策略、
 * 最大深度、最大条目数与最大字节数收敛结果，任何上限触发即停止，避免无限遍历。
 */
import type { Dirent } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { isPathInsideRoot } from './ovnfsPathCore';

/** 遍历条目类型 */
export type OvnfsWalkEntryKind = 'file' | 'directory' | 'symlink';

/** 遍历截断原因 */
export type OvnfsWalkTruncation = 'entries' | 'bytes' | 'depth';

/** 遍历选项 */
export interface OvnfsWalkOptions {
  /** 工作区根目录 */
  root: string;
  /** 忽略名称或相对路径列表 */
  ignore?: readonly string[];
  /** 最大条目深度，根为 0 */
  maxDepth?: number;
  /** 最大条目数 */
  maxEntries?: number;
  /** 最大文件字节数 */
  maxBytes?: number;
  /** 是否包含隐藏条目 */
  includeHidden?: boolean;
  /** 是否跟随符号链接 */
  followSymlinks?: boolean;
}

/** 遍历条目 */
export interface OvnfsWalkEntry {
  /** 相对根目录的 POSIX 路径 */
  relativePath: string;
  /** 条目类型 */
  kind: OvnfsWalkEntryKind;
  /** 文件字节数，目录为 0 */
  size: number;
  /** 距根目录的深度 */
  depth: number;
}

/** 跳过统计 */
export interface OvnfsWalkSkipped {
  /** 跳过的隐藏条目数 */
  hidden: number;
  /** 命中的忽略条目数 */
  ignored: number;
  /** 未跟随的符号链接数 */
  symlinks: number;
  /** 因指向根目录外而拒绝跟随的链接数 */
  escapes: number;
}

/** 遍历结果 */
export interface OvnfsWalkResult {
  /** 归一化根目录 */
  root: string;
  /** 有界遍历条目 */
  entries: OvnfsWalkEntry[];
  /** 是否发生截断 */
  truncated: boolean;
  /** 截断原因 */
  truncatedBy?: OvnfsWalkTruncation;
  /** 已统计文件总字节数 */
  totalBytes: number;
  /** 跳过统计 */
  skipped: OvnfsWalkSkipped;
}

/** 遍历待处理目录 */
interface PendingDirectory {
  /** 真实绝对路径 */
  absolutePath: string;
  /** 相对 POSIX 路径 */
  relativePath: string;
  /** 目录深度 */
  depth: number;
}

/** 默认最大深度 */
const DEFAULT_MAX_DEPTH = 8;

/** 默认最大条目数 */
const DEFAULT_MAX_ENTRIES = 2000;

/** 默认最大字节数 */
const DEFAULT_MAX_BYTES = 8 * 1024 * 1024;

/** 把未知上限归一为非负整数 */
function normalizeLimit(value: number | undefined, fallback: number): number {
  if (value === undefined) return fallback;
  if (!Number.isFinite(value)) return fallback;
  return Math.max(0, Math.floor(value));
}

/** 按代码单元比较名称，保证跨区域设置稳定 */
function compareNames(a: Dirent, b: Dirent): number {
  if (a.name === b.name) return 0;
  return a.name < b.name ? -1 : 1;
}

/** 归一忽略列表为 POSIX 相对路径集合 */
function normalizeIgnoreList(ignore: readonly string[] | undefined): string[] {
  const result: string[] = [];
  for (const item of ignore ?? []) {
    const normalized = item.trim().replace(/\\/g, '/').replace(/^\.\//, '').replace(/\/+$/, '');
    if (normalized && !result.includes(normalized)) result.push(normalized);
  }
  return result;
}

/** 判断条目是否命中忽略列表 */
function isIgnored(ignore: readonly string[], relativePath: string, name: string): boolean {
  return ignore.some((item) => name === item || relativePath === item || relativePath.startsWith(`${item}/`));
}

/** 判断名称是否为隐藏条目 */
function isHiddenName(name: string): boolean {
  return name.startsWith('.');
}

/** 安全读取目录条目，失败时按空目录处理 */
async function readDirectory(absolutePath: string): Promise<Dirent[]> {
  try {
    const entries = await fs.readdir(absolutePath, { withFileTypes: true });
    return entries.sort(compareNames);
  } catch {
    return [];
  }
}

/** 读取文件或链接大小，失败时返回 0 */
async function readSize(absolutePath: string): Promise<number> {
  try {
    const stat = await fs.lstat(absolutePath);
    return stat.size;
  } catch {
    return 0;
  }
}

/**
 * 有界遍历工作区目录
 *
 * 同一目录内按名称升序产出，子目录在本层条目之后按升序推进；
 * 达到任一条目、字节或深度上限即停止，结果可复现。
 *
 * @param options 遍历选项
 * @returns 有界遍历结果
 */
export async function walkOvnfsWorkspace(options: OvnfsWalkOptions): Promise<OvnfsWalkResult> {
  const root = path.resolve(options.root);
  const maxDepth = normalizeLimit(options.maxDepth, DEFAULT_MAX_DEPTH);
  const maxEntries = normalizeLimit(options.maxEntries, DEFAULT_MAX_ENTRIES);
  const maxBytes = normalizeLimit(options.maxBytes, DEFAULT_MAX_BYTES);
  const includeHidden = options.includeHidden === true;
  const followSymlinks = options.followSymlinks === true;
  const ignore = normalizeIgnoreList(options.ignore);
  const skipped: OvnfsWalkSkipped = { hidden: 0, ignored: 0, symlinks: 0, escapes: 0 };
  const entries: OvnfsWalkEntry[] = [];
  const visitedDirectories = new Set<string>();
  const stack: PendingDirectory[] = [{ absolutePath: root, relativePath: '', depth: 0 }];
  let totalBytes = 0;
  let truncatedBy: OvnfsWalkTruncation | undefined;

  if (followSymlinks) {
    const realRoot = await fs.realpath(root).catch(() => root);
    visitedDirectories.add(realRoot);
  }

  while (stack.length > 0) {
    const current = stack.pop() as PendingDirectory;
    if (current.depth >= maxDepth) {
      if (current.depth > 0) truncatedBy = truncatedBy ?? 'depth';
      continue;
    }
    const children = await readDirectory(current.absolutePath);
    const pendingChildren: PendingDirectory[] = [];
    let stopped = false;

    for (const child of children) {
      const relativePath = current.relativePath ? `${current.relativePath}/${child.name}` : child.name;
      if (!includeHidden && isHiddenName(child.name)) {
        skipped.hidden += 1;
        continue;
      }
      if (isIgnored(ignore, relativePath, child.name)) {
        skipped.ignored += 1;
        continue;
      }
      const absolutePath = path.join(current.absolutePath, child.name);
      const depth = current.depth + 1;
      if (entries.length >= maxEntries) {
        truncatedBy = 'entries';
        stopped = true;
        break;
      }
      if (child.isSymbolicLink()) {
        const size = await readSize(absolutePath);
        entries.push({ relativePath, kind: 'symlink', size, depth });
        if (!followSymlinks) {
          skipped.symlinks += 1;
          continue;
        }
        const targetStat = await fs.stat(absolutePath).catch(() => undefined);
        if (!targetStat?.isDirectory()) continue;
        const realTarget = await fs.realpath(absolutePath).catch(() => absolutePath);
        if (!isPathInsideRoot(root, realTarget)) {
          skipped.escapes += 1;
          continue;
        }
        if (visitedDirectories.has(realTarget)) {
          skipped.symlinks += 1;
          continue;
        }
        visitedDirectories.add(realTarget);
        pendingChildren.push({ absolutePath, relativePath, depth });
        continue;
      }
      if (child.isDirectory()) {
        entries.push({ relativePath, kind: 'directory', size: 0, depth });
        pendingChildren.push({ absolutePath, relativePath, depth });
        continue;
      }
      const size = await readSize(absolutePath);
      if (totalBytes + size > maxBytes) {
        truncatedBy = 'bytes';
        stopped = true;
        break;
      }
      totalBytes += size;
      entries.push({ relativePath, kind: 'file', size, depth });
    }

    if (stopped) break;
    for (let index = pendingChildren.length - 1; index >= 0; index -= 1) {
      stack.push(pendingChildren[index]);
    }
  }

  return {
    root,
    entries,
    truncated: truncatedBy !== undefined,
    truncatedBy,
    totalBytes,
    skipped,
  };
}
