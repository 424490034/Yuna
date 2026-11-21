/**
 * OVNFS 工作区有界遍历核心
 *
 * 职责：以确定性顺序遍历真实目录，按忽略列表、隐藏文件策略、符号链接策略、
 * 最大深度、最大条目数与最大字节数收敛结果，任何上限触发即停止，避免无限遍历。
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { isPathInsideRoot } from './ovnfsPathCore';
import {
  DEFAULT_MAX_BYTES,
  DEFAULT_MAX_DEPTH,
  DEFAULT_MAX_ENTRIES,
  isHiddenName,
  isIgnored,
  normalizeIgnoreList,
  normalizeLimit,
  readDirectory,
  readSize,
} from './ovnfsWorkspaceWalkScan';
import type {
  OvnfsWalkEntry,
  OvnfsWalkOptions,
  OvnfsWalkResult,
  OvnfsWalkSkipped,
  OvnfsWalkTruncation,
} from './ovnfsWorkspaceWalkTypes';

export type {
  OvnfsWalkEntry,
  OvnfsWalkEntryKind,
  OvnfsWalkOptions,
  OvnfsWalkResult,
  OvnfsWalkSkipped,
  OvnfsWalkTruncation,
} from './ovnfsWorkspaceWalkTypes';

/** 遍历待处理目录 */
interface PendingDirectory {
  /** 真实绝对路径 */
  absolutePath: string;
  /** 相对 POSIX 路径 */
  relativePath: string;
  /** 目录深度 */
  depth: number;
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
