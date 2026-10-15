/**
 * workspaceFileIndexService — 工作区文件索引服务（主进程）。
 *
 * 组合遍历缓存与遍历核心，作为工作区文件清单的单一来源：
 * - `list` 命中缓存直接返回，未命中异步遍历并回填（非阻塞）；
 * - 写/删/重命名后 `invalidate(prefix)` 精确失效，下次查询重建；
 * - `status` 暴露就绪/构建中状态。
 * 默认 IO 基于 fs.promises；测试可注入内存 IO。
 */

import fs from 'node:fs';
import path from 'node:path';

import { WorkspaceWalkCache, computeWalkCacheKey, type WalkOptions } from './workspaceWalkCacheCore';
import { projectFileEntriesWithMtime, projectFilePaths } from './workspaceIndexQueryCore';
import { walkWorkspace, type CollectedEntry, type WalkIo, type WalkRunOptions } from './workspaceWalkCore';

/** 默认文件系统适配层（fs.promises） */
export const defaultWalkIo: WalkIo = {
  readdir: async (dir) => {
    const dirents = await fs.promises.readdir(dir, { withFileTypes: true });
    return dirents.map((d) => ({
      name: d.name,
      isDirectory: d.isDirectory(),
      isFile: d.isFile(),
      isSymbolicLink: d.isSymbolicLink(),
    }));
  },
  stat: async (target) => {
    const stat = await fs.promises.stat(target);
    return { mtimeMs: stat.mtimeMs, size: stat.size, isFile: stat.isFile() };
  },
  join: (...parts) => path.join(...parts),
};

/** 索引服务契约 */
export interface WorkspaceFileIndexService {
  /** 列举工作区文件相对路径（命中缓存或异步遍历） */
  list(root: string, options: WalkRunOptions): Promise<string[]>;
  /** 列举工作区文件相对路径 + mtime */
  listWithMtime(root: string, options: WalkRunOptions): Promise<Array<{ rel: string; mtimeMs: number }>>;
  /** 索引状态：构建中 / 就绪 */
  status(root: string): 'ready' | 'building';
  /** 失效：按根前缀丢弃缓存（无参数清空） */
  invalidate(prefix?: string): void;
}

/** 空结果再校验的最小缓存年龄（毫秒）：覆盖「首次扫描时目录尚空、随后文件出现」 */
const EMPTY_RECHECK_MS = 200;

/** 条目负载字节估算（缓存容量控制用） */
function estimateBytes(entries: CollectedEntry[]): number {
  let bytes = entries.length * 24;
  for (const entry of entries) {
    bytes += (entry.rel.length + 1) * 2;
  }
  return bytes;
}

/**
 * 创建工作区文件索引服务。
 * @param deps 可选注入（io / cache），缺省用 fs.promises 与默认策略缓存
 */
export function createWorkspaceFileIndexService(deps?: {
  io?: WalkIo;
  cache?: WorkspaceWalkCache<CollectedEntry[]>;
}): WorkspaceFileIndexService {
  const io = deps?.io ?? defaultWalkIo;
  const cache = deps?.cache ?? new WorkspaceWalkCache<CollectedEntry[]>();
  const building = new Set<string>();

  /** 取条目（命中缓存或遍历回填） */
  const collect = async (root: string, options: WalkRunOptions): Promise<CollectedEntry[]> => {
    const cached = cache.lookup(root, options as WalkOptions);
    if (cached.hit && cached.value) {
      // info 空结果再校验：首次扫描目录尚空、随后文件出现；年龄未达标直接复用，达标则未受缓存约束重跑
      if (cached.value.length > 0 || cached.ageMs < EMPTY_RECHECK_MS) {
        return cached.value;
      }
    }
    const cacheKey = computeWalkCacheKey(root, options as WalkOptions);
    building.add(cacheKey);
    // info 记录起始代际：遍历期间若发生 invalidate，则丢弃回填（防陈旧快照）
    const startGeneration = cache.generation;
    try {
      const entries = await walkWorkspace(root, options, io);
      cache.store(root, options as WalkOptions, entries, estimateBytes(entries), startGeneration);
      return entries;
    } finally {
      building.delete(cacheKey);
    }
  };

  return {
    async list(root, options) {
      return projectFilePaths(await collect(root, options));
    },
    async listWithMtime(root, options) {
      return projectFileEntriesWithMtime(await collect(root, options));
    },
    status(root) {
      return [...building].some((key) => key.startsWith(root.replace(/\\/g, '/').replace(/\/+$/, '')))
        ? 'building'
        : 'ready';
    },
    invalidate(prefix) {
      cache.invalidate(prefix);
    },
  };
}
