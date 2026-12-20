/**
 * workspaceWalkCore — 工作区文件遍历纯核心（IO 经可注入适配层，便于单测）。
 *
 * 语义：
 * - 忽略集目录跳过；点开头目录默认跳过（includeDotDirs 时纳入）；
 * - `order=path` 时每层按文件名排序后再访问（确定性）；
 * - `followLinks` 三态：never 跳过符号链接目录，roots 单独处理根，always 全跟随；
 * - `detail=full` 时为文件补充 mtime/size（供排序，消除二次全量 stat）；
 * - 目录打开错误经 onDirError 上报后继续（缺省静默跳过）；
 * - 每个目录的条目按队列顺序稳定产出，`onEntries` 可在整轮遍历结束前收到首结果；
 * - 慢列目录（网络挂载/冷缓存）按需预读后续目录，快速本地遍历不增加调度开销；
 * - 同一相对路径的目录/文件只产出一次，预读不会引入重复路径。
 */

import { Deque } from '@deepseek-ai/dsh-deque';
import type { GitignoreCascade } from '../../../gitignoreCascadeCore';
import { isIgnoredDirName, normalizeIgnoreDirNames } from '../../../nodeServer/server/ideAsync/workspaceIgnoreSet';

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
  /** 读取目录（入参路径） */
  readdir(dir: string): Promise<WalkDirEntry[]>;
  /** 读取 stat（入参路径） */
  stat(target: string): Promise<WalkStatInfo>;
  /** 拼接路径（平台分隔符） */
  join(...parts: string[]): string;
}

/** 可收集条目 */
export interface CollectedEntry {
  /** 相对根目录的路径（斜杠分隔） */
  rel: string;
  /** 类型 */
  type: 'file' | 'dir';
  /** mtime（毫秒；仅 detail=full 且为文件时填充） */
  mtimeMs?: number;
  /** 字节大小（仅 detail=full 且为文件时填充） */
  size?: number;
}

/** 遍历选项（与缓存层同段，向 workspaceWalkCacheCore.WalkOptions 的结构子集） */
export interface WalkRunOptions {
  includeDotDirs: boolean;
  /** 忽略目录集（调用方可取 workspaceIgnoreSet 的单一来源默认集） */
  ignoreDirs: readonly string[];
  maxFiles: number;
  followLinks: 'never' | 'roots' | 'always';
  detail: 'minimal' | 'full';
  order: 'unordered' | 'path';
  /** .gitignore 级联（可选；缺省不启用，行为不变） */
  gitignore?: GitignoreCascade;
  /** .gitignore 级联指纹（可选；参与缓存键，规则变化时区分快照） */
  gitignoreSignature?: string;
  /** 流式回调：目录按稳定顺序产出条目时调用（只读，异步遍历结束前可能多次触发） */
  onEntries?: (entries: readonly CollectedEntry[]) => void;
  /** 预读策略：auto 仅慢列目录启用，off 关闭，always 强制（网络挂载/验收用） */
  readAhead?: 'auto' | 'off' | 'always';
}

/** 单次目录读取结果 */
interface DirListing {
  /** 相对路径 */
  rel: string;
  /** 绝对路径（错误上报用） */
  abs: string;
  /** 目录项（失败为空） */
  entries: WalkDirEntry[];
  /** 失败原因（成功为 null） */
  error: unknown;
  /** 本次读取耗时（毫秒） */
  elapsedMs: number;
}

/** 并发任务限流器 */
type TaskLimiter = <T>(task: () => Promise<T>) => Promise<T>;

/** 目录读取延迟桶 */
interface ReadDirRequest {
  /** 根目录 */
  root: string;
  /** 相对目录 */
  rel: string;
  /** IO 适配层 */
  io: WalkIo;
  /** 并发限流器 */
  limit: TaskLimiter;
}

/** stat 并发上限（full 细节采集用） */
const STAT_CONCURRENCY = 16;

/** 目录读取并发上限（严格等价于串行 BFS 的有界并行） */
export const WALK_DIR_CONCURRENCY = 4;

/** 判定慢列目录的移动平均阈值（100 微秒；本地热缓存通常低于此值） */
export const WALK_SLOW_LISTING_MS = 0.1;

/** 预读任务持有上限（避免一次枚举整棵深层树） */
const WALK_READ_AHEAD_MAX_QUEUE = WALK_DIR_CONCURRENCY * 4;

/** 单调时钟（微秒级 latency 观测） */
function nowMs(): number {
  const perf = globalThis.performance;
  return perf && typeof perf.now === 'function' ? perf.now() : Date.now();
}

/** 创建并发限流器（超过上限的任务排队，保持提交顺序） */
function createTaskLimiter(limit: number): TaskLimiter {
  const max = Math.max(1, Math.floor(limit));
  let active = 0;
  const queue = new Deque<() => void>();
  const drain = (): void => {
    while (active < max && queue.size > 0) {
      const start = queue.popFront();
      start?.();
    }
  };
  return <T>(task: () => Promise<T>): Promise<T> =>
    new Promise<T>((resolve, reject) => {
      const start = (): void => {
        active += 1;
        task().then(
          (value) => {
            active -= 1;
            resolve(value);
            drain();
          },
          (error: unknown) => {
            active -= 1;
            reject(error);
            drain();
          },
        );
      };
      if (active < max) {
        start();
        return;
      }
      queue.pushBack(start);
    });
}

/** 读取单个目录（失败不抛出，交给调用方按队列顺序上报） */
async function readDirListing(request: ReadDirRequest): Promise<DirListing> {
  const { root, rel, io, limit } = request;
  const abs = rel ? io.join(root, rel) : root;
  const started = nowMs();
  try {
    const entries = await limit(() => io.readdir(abs));
    return { rel, abs, entries, error: null, elapsedMs: nowMs() - started };
  } catch (error: unknown) {
    return { rel, abs, entries: [], error, elapsedMs: nowMs() - started };
  }
}

/** 依据移动平均延迟判断是否预读 */
function shouldReadAhead(options: WalkRunOptions, latencyMs: number): boolean {
  if (options.readAhead === 'off') {
    return false;
  }
  if (options.readAhead === 'always') {
    return true;
  }
  return latencyMs >= WALK_SLOW_LISTING_MS;
}

/**
 * 以稳定 BFS 顺序遍历工作区文件/目录，边遍历边按目录产出。
 * @param root 根目录（绝对或相对路径）
 * @param options 遍历选项
 * @param io 文件系统适配层
 * @param onDirError 目录打开失败回调（缺省静默；同波仍按队列序上报）
 */
export async function walkWorkspace(
  root: string,
  options: WalkRunOptions,
  io: WalkIo,
  onDirError?: (dir: string, err: unknown) => void,
): Promise<CollectedEntry[]> {
  // info 忽略集经单一来源归一（去空白/去重；win32 目录名大小写不敏感）
  const ignore = new Set(normalizeIgnoreDirNames(options.ignoreDirs));
  const limit = createTaskLimiter(WALK_DIR_CONCURRENCY);
  const files: CollectedEntry[] = [];
  // info 文件/目录已收集集合：预读与重复目录项都只保留一条
  const seenDirs = new Set<string>(['']);
  const seenFiles = new Set<string>();
  // info 预读任务：以相对路径为键，进入对应波次时直接复用
  const prefetched = new Map<string, Promise<DirListing>>();
  const base = root.replace(/\\/g, '/').replace(/\/+$/, '');
  const startListing = (rel: string): Promise<DirListing> => readDirListing({ root, rel, io, limit });
  let latencyMs = 0;
  let wave: string[] = [''];
  let hitMax = false;

  // info 仅在慢列目录或显式要求时预读，避免本地快速遍历的额外调度
  const prefetch = (rel: string): void => {
    if (options.readAhead === 'off' || prefetched.has(rel) || files.length >= options.maxFiles) {
      return;
    }
    if (!shouldReadAhead(options, latencyMs) || prefetched.size >= WALK_READ_AHEAD_MAX_QUEUE) {
      return;
    }
    prefetched.set(rel, startListing(rel));
  };

  while (wave.length > 0 && !hitMax && files.length < options.maxFiles) {
    const current = wave;
    wave = [];
    // info 整波任务同时提交：限流器保证并发上限，消费侧严格按队列序 await
    const tasks = current.map((rel) => {
      const ahead = prefetched.get(rel);
      if (ahead) {
        prefetched.delete(rel);
        return ahead;
      }
      return startListing(rel);
    });
    const next: string[] = [];

    for (let index = 0; index < current.length; index += 1) {
      const listing = await tasks[index]!;
      // info 移动平均：慢目录（网络挂载/冷缓存）才触发后续预读
      latencyMs = latencyMs === 0 ? listing.elapsedMs : (latencyMs * 7 + listing.elapsedMs) / 8;
      if (listing.error) {
        onDirError?.(listing.abs, listing.error);
        continue;
      }
      const relDir = current[index]!;
      const ordered =
        options.order === 'path'
          ? [...listing.entries].sort((a, b) => a.name.localeCompare(b.name, 'en', { sensitivity: 'base' }))
          : listing.entries;
      const batch: CollectedEntry[] = [];
      // info 先算本目录各条目相对路径：gitignore 判定改为整批并发，避免逐条串行 await
      const relsOfDir = ordered.map((entry) => (relDir ? `${relDir}/${entry.name}` : entry.name));
      let ignoredFlags: boolean[] = [];
      if (options.gitignore && ordered.length > 0) {
        const cascade = options.gitignore;
        const checks = ordered.map((entry, entryIndex) => {
          // info 静态过滤已排除的条目不查级联，减少无谓调用
          if (entry.isDirectory) {
            if (isIgnoredDirName(entry.name, ignore)) {
              return Promise.resolve(false);
            }
            if (!options.includeDotDirs && entry.name.startsWith('.')) {
              return Promise.resolve(false);
            }
            if (entry.isSymbolicLink && options.followLinks !== 'always') {
              return Promise.resolve(false);
            }
            return cascade.isIgnored(relsOfDir[entryIndex]!, true);
          }
          if (entry.isFile) {
            return cascade.isIgnored(relsOfDir[entryIndex]!, false);
          }
          return Promise.resolve(false);
        });
        ignoredFlags = await Promise.all(checks);
      }

      for (let entryIndex = 0; entryIndex < ordered.length; entryIndex += 1) {
        const entry = ordered[entryIndex]!;
        const rel = relsOfDir[entryIndex]!;
        if (entry.isDirectory) {
          if (isIgnoredDirName(entry.name, ignore)) {
            continue;
          }
          if (!options.includeDotDirs && entry.name.startsWith('.')) {
            continue;
          }
          if (entry.isSymbolicLink && options.followLinks !== 'always') {
            continue;
          }
          // info gitignore 命中的目录整棵跳过（不消耗名额）
          if (ignoredFlags[entryIndex]) {
            continue;
          }
          if (seenDirs.has(rel)) {
            continue;
          }
          seenDirs.add(rel);
          next.push(rel);
          prefetch(rel);
          continue;
        }
        if (!entry.isFile) {
          continue;
        }
        if (files.length + batch.length >= options.maxFiles) {
          hitMax = true;
          break;
        }
        // info gitignore 命中的文件不产出，也不占用名额
        if (ignoredFlags[entryIndex]) {
          continue;
        }
        if (seenFiles.has(rel)) {
          continue;
        }
        seenFiles.add(rel);
        batch.push({ rel, type: 'file' });
      }

      if (options.detail === 'full' && batch.length > 0) {
        await attachDetails(base, batch, io);
      }
      if (batch.length > 0) {
        files.push(...batch);
        // info 产出副本，调用方修改不影响最终结果
        options.onEntries?.(batch.map((entry) => ({ ...entry })));
      }
      if (hitMax) {
        break;
      }
    }

    wave = next;
  }

  return files.map((entry) => ({ ...entry, rel: entry.rel.replace(/\\/g, '/') }));
}

/** 为一批文件补充 mtime/size（有界并发，失败保留条目但不补字段） */
async function attachDetails(base: string, files: CollectedEntry[], io: WalkIo): Promise<void> {
  let cursor = 0;
  const worker = async (): Promise<void> => {
    for (;;) {
      const index = cursor;
      cursor += 1;
      if (index >= files.length) {
        return;
      }
      const entry = files[index]!;
      try {
        const stat = await io.stat(io.join(base, entry.rel));
        if (stat.isFile) {
          entry.mtimeMs = stat.mtimeMs;
          entry.size = stat.size;
        }
      } catch {
        // info stat 失败保留条目本身，字段缺省，避免整批丢失
      }
    }
  };
  const workers = Math.min(STAT_CONCURRENCY, Math.max(1, files.length));
  await Promise.all(Array.from({ length: workers }, () => worker()));
}
