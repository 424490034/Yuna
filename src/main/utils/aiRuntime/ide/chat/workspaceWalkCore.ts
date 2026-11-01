/**
 * workspaceWalkCore — 工作区文件遍历纯核心（IO 经可注入适配层，便于单测）。
 *
 * 语义：
 * - 忽略集目录跳过；点开头目录默认跳过（includeDotDirs 时纳入）；
 * - `order=path` 时每层按文件名排序后再访问（确定性）；
 * - `followLinks` 三态：never 跳过符号链接目录，roots 单独处理根，always 全跟随；
 * - `detail=full` 时为文件补充 mtime/size（供排序，消除二次全量 stat）；
 * - 目录打开错误经 onDirError 上报后继续（缺省静默跳过）。
 */

import type { GitignoreCascade } from '../../../gitignoreCascadeCore';

/** 目录项（readdir 适配产物） */
export interface WalkDirEntry {
  name: string;
  isDirectory: boolean;
  isFile: boolean;
  isSymbolicLink: boolean;
}

/** stat 适配产物 */
export interface WalkStatInfo {
  mtimeMs: number;
  size: number;
  isFile: boolean;
}

/** 文件系统适配层（默认实现见 workspaceFileIndexService；测试注入内存实现） */
export interface WalkIo {
  /** 读取目录（绝对路径） */
  readdir(dir: string): Promise<WalkDirEntry[]>;
  /** 读取 stat（绝对路径） */
  stat(target: string): Promise<WalkStatInfo>;
  /** 拼接路径（平台分隔符） */
  join(...parts: string[]): string;
}

/** 采集条目 */
export interface CollectedEntry {
  /** 工作区相对路径（正斜杠） */
  rel: string;
  /** 类型 */
  type: 'file' | 'dir';
  /** mtime（毫秒；仅 detail=full 且为文件时有值） */
  mtimeMs?: number;
  /** 字节大小（仅 detail=full 且为文件时有值） */
  size?: number;
}

/** 遍历选项（与缓存键同形，见 workspaceWalkCacheCore.WalkOptions 的结构子集） */
export interface WalkRunOptions {
  includeDotDirs: boolean;
  ignoreDirs: readonly string[];
  maxFiles: number;
  followLinks: 'never' | 'roots' | 'always';
  detail: 'minimal' | 'full';
  order: 'unordered' | 'path';
  /** .gitignore 级联（可选；缺省不启用，行为不变） */
  gitignore?: GitignoreCascade;
}

/** stat 并发上限（full 细节采集） */
const STAT_CONCURRENCY = 16;

/** 目录读取并发上限（波内并行；每层按队列序合成，输出与串行 BFS 严格等价） */
export const WALK_DIR_CONCURRENCY = 4;

/**
 * 以广度优先遍历工作区，返回文件/目录条目（顺序确定）。
 * 同层目录并发读取（上限 WALK_DIR_CONCURRENCY），结果按队列序合成 → 输出与串行遍历一致。
 * @param root 工作区根绝对路径
 * @param options 遍历选项
 * @param io 文件系统适配层
 * @param onDirError 目录打开错误回调（缺省静默跳过；同层内按队列序上报）
 */
export async function walkWorkspace(
  root: string,
  options: WalkRunOptions,
  io: WalkIo,
  onDirError?: (dir: string, err: unknown) => void,
): Promise<CollectedEntry[]> {
  const ignore = new Set(options.ignoreDirs);
  const files: CollectedEntry[] = [];
  const base = root.replace(/\\/g, '/').replace(/\/+$/, '');
  let queue: string[] = [''];

  while (queue.length > 0 && files.length < options.maxFiles) {
    const wave = queue;
    queue = [];
    // info 波内并发读取目录；结果按下标定序回收（顺序与完成时序无关）
    const lists: Array<WalkDirEntry[] | null> = new Array(wave.length).fill(null);
    const failures: Array<{ dir: string; err: unknown } | null> = new Array(wave.length).fill(null);
    let cursor = 0;
    const worker = async (): Promise<void> => {
      for (;;) {
        const index = cursor;
        cursor += 1;
        if (index >= wave.length) {
          return;
        }
        const relDir = wave[index];
        const absDir = relDir ? io.join(root, relDir) : root;
        try {
          lists[index] = await io.readdir(absDir);
        } catch (err) {
          failures[index] = { dir: absDir, err };
        }
      }
    };
    const workers = Math.min(WALK_DIR_CONCURRENCY, wave.length);
    await Promise.all(Array.from({ length: workers }, () => worker()));

    // info 定序合成：严格按队列序处理各目录（错误同序上报），与串行 BFS 输出一致
    for (let index = 0; index < wave.length; index += 1) {
      const failure = failures[index];
      if (failure) {
        onDirError?.(failure.dir, failure.err);
        continue;
      }
      const relDir = wave[index];
      const entries = lists[index] ?? [];
      const ordered =
        options.order === 'path'
          ? [...entries].sort((a, b) => a.name.localeCompare(b.name, 'en', { sensitivity: 'base' }))
          : entries;
      for (const entry of ordered) {
        const rel = relDir ? `${relDir}/${entry.name}` : entry.name;
        if (entry.isDirectory) {
          if (ignore.has(entry.name)) {
            continue;
          }
          if (!options.includeDotDirs && entry.name.startsWith('.')) {
            continue;
          }
          if (entry.isSymbolicLink && options.followLinks !== 'always') {
            continue;
          }
          // info gitignore 级联：目录被忽略则整棵短路（不入队不下钻）
          if (options.gitignore && (await options.gitignore.isIgnored(rel, true))) {
            continue;
          }
          queue.push(rel);
          continue;
        }
        if (entry.isFile) {
          if (files.length >= options.maxFiles) {
            break;
          }
          // info gitignore 级联：文件被忽略不计入结果（也不占配额）
          if (options.gitignore && (await options.gitignore.isIgnored(rel, false))) {
            continue;
          }
          files.push({ rel, type: 'file' });
        }
      }
      if (files.length >= options.maxFiles) {
        break;
      }
    }
  }

  const result = files.map((f) => ({ ...f, rel: f.rel.replace(/\\/g, '/') }));
  if (options.detail === 'full') {
    await attachDetails(base, result, io);
  }
  return result;
}

/** 为文件条目补充 mtime/size（有界并发） */
async function attachDetails(base: string, files: CollectedEntry[], io: WalkIo): Promise<void> {
  let cursor = 0;
  const worker = async (): Promise<void> => {
    for (;;) {
      const index = cursor;
      cursor += 1;
      if (index >= files.length) {
        return;
      }
      const entry = files[index];
      try {
        const stat = await io.stat(io.join(base, entry.rel));
        if (stat.isFile) {
          entry.mtimeMs = stat.mtimeMs;
          entry.size = stat.size;
        }
      } catch {
        // info stat 失败：保留无 mtime 条目（排序时排尾部，不阻塞整体）
      }
    }
  };
  const workers = Math.min(STAT_CONCURRENCY, Math.max(1, files.length));
  await Promise.all(Array.from({ length: workers }, () => worker()));
}
