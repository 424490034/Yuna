/**
 * workspaceFileIndexService — 工作区文件索引服务（主进程）。
 *
 * 组合遍历缓存与遍历核心，作为工作区文件清单的单一来源：
 * - 多根工作区共用同一实例与查询缓存，按规范化根键隔离；根增删/子树失效只影响对应根；
 * - `list` 命中缓存直接返回，未命中异步遍历并回填（非阻塞）；同键并发共享一次遍历（在途单飞）；
 * - 写/删/重命名后按变更路径做「子树增量刷新」：只重走变更目录并原位替换该子树条目，
 *   查询前等待刷新落盘，避免读到半更新快照；同 tick 多路径合并，队列有界，超界回退整根重建；
 * - 快照携带截断标记与指纹（根/规模/mtime/size/gitignore），截断快照不做子树增量；
 * - 挂载持久化存储时，完整遍历与子树增量刷新后落盘快照；查询未命中内存缓存时先加载
 *   warm 快照（根/选项/根 mtime/深层目录 mtime 链/年龄校验，损坏或不匹配由存储层清理后安全重建）；
 * - 深层目录链不可用（旧快照/读取失败）时按更短 TTL 上限判定，收敛应用关闭期间的陈旧窗口；
 * - 失效无法增量时立即清理对应落盘快照，整根/整库失效清理相关快照，避免下次启动加载陈旧数据；
 * - `status` 暴露就绪/构建中状态。
 * 默认 IO 基于 fs.promises；测试可注入内存 IO 与内存快照存储。
 */

import fs from 'node:fs';
import path from 'node:path';

import { WorkspaceWalkCache, computeWalkCacheKey, type WalkOptions } from './workspaceWalkCacheCore';
import { projectFileEntriesWithMtime, projectFilePaths } from './workspaceIndexQueryCore';
import {
  buildWorkspaceIndexSnapshot,
  computeSnapshotDirMtimeSampleLimit,
  isWindowsDrivePath,
  type SnapshotDirMtime,
} from './workspaceIndexSnapshotCore';
import type { SnapshotLoadResult, WorkspaceIndexSnapshotStore } from './workspaceIndexSnapshotStore';
import { walkWorkspace, type CollectedEntry, type WalkIo, type WalkRunOptions } from './workspaceWalkCore';

/** 单根待刷新子树队列上限（超界回退整树重建，防事件风暴下无界增长） */
const MAX_PENDING_SUBTREES = 64;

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
  /** 失效：根内路径做子树增量刷新，根/无参数回退整根重建；无参数清空全部 */
  invalidate(prefix?: string): void;
  /** 迁移重建：会话目录缺失/移动后重建索引；同目录不重建，同一迁移只重建一次 */
  rebaseRoot(recordedRoot: string, currentRoot: string): boolean;
  /** 批量失效：一次匹配多个路径，同根多路径合并为一次子树刷新 */
  invalidateMany(prefixes: readonly string[]): void;
  /** 等待后台快照落盘/清理完成（测试与退出前使用） */
  flush(): Promise<void>;
}

/** 空结果再校验的最小缓存年龄（毫秒）：覆盖「首次扫描时目录尚空、随后文件出现」 */
const EMPTY_RECHECK_MS = 200;

/** 写后预热延迟（毫秒；长于文件监听 400ms 去抖，把写工具与监听的二次失效合并为一次重走） */
const PREWARM_DELAY_MS = 500;

/** 预热的根记录上限（LRU；防长会话增长） */
const MAX_PREWARM_ROOTS = 8;

/** 每根预热的遍历组合上限（LRU） */
const MAX_PREWARM_COMBOS = 3;

/** 规范化路径形态（正斜杠 + 折叠重复分隔符 + 去尾斜杠；保留原始大小写） */
function canonicalRootPath(root: string): string {
  let key = root.replace(/\\/g, '/');
  // info 保留 UNC 前缀双斜杠，不参与重复分隔符折叠
  const isUnc = key.startsWith('//');
  key = key.replace(/\/{2,}/g, '/');
  if (isUnc) {
    key = `/${key}`;
  }
  // info 盘符根（c:/ 或 c:）保留可寻址形态，其余去掉尾部分隔符
  const isDriveRoot = /^[A-Za-z]:\/?$/.test(key);
  if (!isDriveRoot) {
    key = key.replace(/\/+$/, '');
  }
  if (key === '') {
    key = '/';
  }
  if (/^[A-Za-z]:$/.test(key)) {
    key = `${key}/`;
  }
  return key;
}

/**
 * 规范化根键（多根隔离键）。
 * Windows 盘符路径整体折叠大小写，避免 `C:\Foo` 与 `c:\foo` 重复索引；
 * UNC 与非 Windows 路径保持原样。
 */
function normalizeRootKey(root: string): string {
  const key = canonicalRootPath(root);
  return isWindowsDrivePath(key) ? key.toLowerCase() : key;
}

/** 判定两路径是否等价（Windows 盘符路径大小写不敏感） */
function pathsEqual(left: string, right: string): boolean {
  if (isWindowsDrivePath(left)) {
    return left.toLowerCase() === right.toLowerCase();
  }
  return left === right;
}

/** 判定 target 是否等于 root 或位于 root 之下（Windows 盘符路径大小写不敏感） */
function pathUnderOrEqual(target: string, root: string): boolean {
  if (isWindowsDrivePath(root)) {
    const lowerTarget = target.toLowerCase();
    const lowerRoot = root.toLowerCase();
    return lowerTarget === lowerRoot || lowerTarget.startsWith(`${lowerRoot}/`);
  }
  return target === root || target.startsWith(`${root}/`);
}

/** 路径段数（深层目录采样优先级） */
function pathDepth(rel: string): number {
  return rel.split('/').length;
}

/** 枚举路径自身及其各级祖先目录（未注册根写事件时按子树清理快照） */
function ancestorRootKeys(prefix: string): string[] {
  const key = normalizeRootKey(prefix);
  const out: string[] = [];
  if (/^[A-Za-z]:\//.test(key)) {
    const drive = key.slice(0, 2);
    out.push(drive);
    let acc = `${drive}/`;
    for (const segment of key.slice(3).split('/').filter(Boolean)) {
      acc = acc.endsWith('/') ? `${acc}${segment}` : `${acc}/${segment}`;
      out.push(acc);
    }
    return out;
  }
  if (key.startsWith('//')) {
    let acc = '//';
    for (const segment of key.slice(2).split('/').filter(Boolean)) {
      acc = acc === '//' ? `//${segment}` : `${acc}/${segment}`;
      out.push(acc);
    }
    return out;
  }
  let acc = '';
  for (const segment of key.split('/').filter(Boolean)) {
    if (acc === '') {
      acc = key.startsWith('/') ? `/${segment}` : segment;
    } else {
      acc = `${acc}/${segment}`;
    }
    out.push(acc);
  }
  return out;
}

/** 条目负载字节估算（缓存容量控制用） */
function estimateBytes(entries: CollectedEntry[]): number {
  let bytes = entries.length * 24;
  for (const entry of entries) {
    bytes += (entry.rel.length + 1) * 2;
  }
  return bytes;
}

/** 计算快照指纹：根/规模/mtime/size 聚合/gitignore 指纹（并发替换守卫与观测用） */
function computeFingerprint(root: string, options: WalkRunOptions, entries: CollectedEntry[]): string {
  let mtimeSum = 0;
  let sizeSum = 0;
  for (const entry of entries) {
    mtimeSum += entry.mtimeMs ?? 0;
    sizeSum += entry.size ?? 0;
  }
  return [
    normalizeRootKey(root),
    String(options.maxFiles),
    options.detail,
    String(entries.length),
    String(mtimeSum),
    String(sizeSum),
    options.gitignoreSignature ?? '',
  ].join('\u0003');
}

/**
 * 目标绝对路径相对根的路径；根自身返回空串，不在根下返回 null。
 * 比较按盘符路径大小写不敏感，但返回值保留目标原始大小写，避免索引路径逐层被小写化。
 */
function relFromRoot(root: string, target: string): string | null {
  const rootPath = canonicalRootPath(root);
  const targetPath = canonicalRootPath(target);
  if (pathsEqual(targetPath, rootPath)) {
    return '';
  }
  if (!pathUnderOrEqual(targetPath, rootPath)) {
    return null;
  }
  // info 两侧规范化后长度可能仅大小写不同，按根长度切分即可保留目标大小写
  return targetPath.slice(rootPath.length + 1);
}

/** 从已有条目中取实际大小写的相对前缀（盘符路径大小写不敏感时还原磁盘真实形态） */
function canonicalizeRelPrefix(
  entries: readonly CollectedEntry[],
  rel: string,
  caseInsensitive: boolean,
): string {
  if (!caseInsensitive || rel === '') {
    return rel;
  }
  const depth = rel.split('/').length;
  const lowerRel = rel.toLowerCase();
  for (const entry of entries) {
    const segments = entry.rel.split('/');
    if (segments.length < depth) {
      continue;
    }
    const candidate = segments.slice(0, depth).join('/');
    if (candidate.toLowerCase() === lowerRel) {
      return candidate;
    }
  }
  return rel;
}

/** 条目是否等于或位于指定相对目录下（可大小写不敏感） */
function relUnderOrEqual(entryRel: string, rel: string, caseInsensitive: boolean): boolean {
  if (caseInsensitive) {
    const lowerEntry = entryRel.toLowerCase();
    const lowerRel = rel.toLowerCase();
    return lowerEntry === lowerRel || lowerEntry.startsWith(`${lowerRel}/`);
  }
  return entryRel === rel || entryRel.startsWith(`${rel}/`);
}

/** 失效目标解析结果（某根 + 遍历组合对应的子树刷新计划） */
interface RefreshTarget {
  /** 遍历根（原始路径） */
  root: string;
  /** 遍历选项 */
  options: WalkRunOptions;
  /** 缓存键 */
  cacheKey: string;
  /** 需重走的子树绝对目录；null 表示整根重建 */
  absDir: string | null;
}

/** 热快照加载结果（条目 + 截断标记） */
interface WarmSnapshotPayload {
  /** 快照条目 */
  entries: CollectedEntry[];
  /** 快照是否因文件上限截断 */
  truncated: boolean;
}

/** 待处理子树刷新状态（按缓存键聚合，同 tick 多次失效合并） */
interface PendingRefresh {
  /** 遍历根 */
  root: string;
  /** 遍历选项 */
  options: WalkRunOptions;
  /** 待重走子树绝对目录集合 */
  dirs: Set<string>;
  /** 是否退化为整根重建 */
  full: boolean;
  /** 进行中的刷新 Promise（查询前需等待，保证读到最新快照） */
  promise: Promise<void> | null;
}

/**
 * 创建工作区文件索引服务。
 * @param deps 可选注入（io / cache），缺省用 fs.promises 与默认策略缓存
 */
export function createWorkspaceFileIndexService(deps?: {
  io?: WalkIo;
  cache?: WorkspaceWalkCache<CollectedEntry[]>;
  snapshotStore?: WorkspaceIndexSnapshotStore;
}): WorkspaceFileIndexService {
  const io = deps?.io ?? defaultWalkIo;
  const cache = deps?.cache ?? new WorkspaceWalkCache<CollectedEntry[]>();
  const snapshotStore = deps?.snapshotStore;
  const building = new Set<string>();
  /** 在途遍历（同键并发共享一次 walk；消费者与预热共用）；携带起始代际以拒绝跨失效复用 */
  const inFlight = new Map<string, { generation: number; promise: Promise<CollectedEntry[]> }>();
  /** 最近消费过的 (根, 遍历选项) 组合（预热注册表；有界 LRU） */
  const combosByRoot = new Map<string, Map<string, { root: string; options: WalkRunOptions }>>();
  /** 每根预热去抖定时器 */
  const prewarmTimers = new Map<string, ReturnType<typeof setTimeout>>();
  /** 进行中的子树增量刷新（按缓存键聚合；查询前等待，避免读到半更新快照） */
  const pendingRefresh = new Map<string, PendingRefresh>();
  /** 后台落盘/清理任务串行链（避免同一快照并发写） */
  let persistChain: Promise<void> = Promise.resolve();

  /** 追加后台持久化任务（失败静默，链上不抛断） */
  const enqueueSnapshotTask = (task: () => Promise<void>): Promise<void> => {
    const next = persistChain.then(task).catch(() => {});
    persistChain = next;
    return next;
  };

  /** 读取根目录 mtime（失败返回 null，表示无法校验/落盘） */
  const readRootMtime = async (root: string): Promise<number | null> => {
    try {
      const stat = await io.stat(root);
      return stat.mtimeMs;
    } catch {
      return null;
    }
  };

  /**
   * 采样深层目录 mtime：目录由条目相对路径派生，深层优先并截断到上限；
   * 单个目录读取失败视为本次不可采样（跳过），整体为空时由 TTL 上限兜底。
   */
  const collectDirMtimes = async (root: string, entries: readonly CollectedEntry[]): Promise<SnapshotDirMtime[]> => {
    const dirs = new Set<string>();
    let maxDepth = 0;
    for (const entry of entries) {
      const segments = entry.rel.split('/').filter(Boolean);
      const limit = entry.type === 'dir' ? segments.length : segments.length - 1;
      let acc = '';
      for (let index = 0; index < limit; index += 1) {
        const segment = segments[index]!;
        acc = acc === '' ? segment : `${acc}/${segment}`;
        dirs.add(acc);
        maxDepth = Math.max(maxDepth, pathDepth(acc));
      }
    }
    if (dirs.size === 0) {
      return [];
    }
    // info 采样上限随目录规模与深度自适应：小仓全量覆盖，大仓收敛到绝对上限
    const sampleLimit = computeSnapshotDirMtimeSampleLimit({ dirCount: dirs.size, maxDepth });
    // info 深层目录优先采样：根 mtime 覆盖顶层变化，深层链专门弥补关闭期间的子树增删
    const sampled = [...dirs]
      .sort((left, right) => pathDepth(right) - pathDepth(left) || left.localeCompare(right))
      .slice(0, sampleLimit);
    const out: SnapshotDirMtime[] = [];
    for (const rel of sampled) {
      try {
        const stat = await io.stat(io.join(root, rel));
        if (Number.isFinite(stat.mtimeMs)) {
          out.push({ rel, mtimeMs: stat.mtimeMs });
        }
      } catch {
        // info 目录已消失：本次不记录，结构变化由重建/下次采样覆盖
      }
    }
    out.sort((left, right) => left.rel.localeCompare(right.rel));
    return out;
  };

  /** 立即持久化快照（统计根 mtime；无存储或失败时静默跳过） */
  const persistSnapshotNow = async (
    root: string,
    options: WalkRunOptions,
    entries: readonly CollectedEntry[],
    truncated: boolean,
  ): Promise<void> => {
    if (!snapshotStore) {
      return;
    }
    const rootMtimeMs = await readRootMtime(root);
    if (rootMtimeMs === null) {
      return;
    }
    const dirMtimes = await collectDirMtimes(root, entries);
    const snapshot = buildWorkspaceIndexSnapshot({ root, options, entries, rootMtimeMs, dirMtimes, truncated });
    try {
      await snapshotStore.save(snapshot);
    } catch {
      // info 落盘失败静默：下次重走自然重写
    }
  };

  /** 排队持久化快照（不阻塞查询返回） */
  const enqueuePersistSnapshot = (
    root: string,
    options: WalkRunOptions,
    entries: readonly CollectedEntry[],
    truncated: boolean,
  ): void => {
    if (!snapshotStore) {
      return;
    }
    void enqueueSnapshotTask(() => persistSnapshotNow(root, options, entries, truncated));
  };

  /** 立即删除某根/选项的持久化快照（增量不可用时防下次启动加载陈旧快照） */
  const removePersistedSnapshotNow = async (root: string, options: WalkRunOptions): Promise<void> => {
    if (!snapshotStore) {
      return;
    }
    try {
      await snapshotStore.remove(root, options);
    } catch {
      // info 删除失败静默：下次加载会按校验结果重建
    }
  };

  /** 排队删除某根/选项的持久化快照 */
  const enqueueRemovePersistedSnapshot = (root: string, options: WalkRunOptions): void => {
    if (!snapshotStore) {
      return;
    }
    void enqueueSnapshotTask(() => removePersistedSnapshotNow(root, options));
  };

  /** 排队删除某根下全部选项的持久化快照（根迁移/整库清空用） */
  const enqueueRemovePersistedRoot = (root: string): void => {
    if (!snapshotStore) {
      return;
    }
    void enqueueSnapshotTask(async () => {
      try {
        await snapshotStore.removeRoot(root);
      } catch {
        // info 删除失败静默
      }
    });
  };

  /** 排队清空全部持久化快照 */
  const enqueueClearPersistedSnapshots = (): void => {
    if (!snapshotStore) {
      return;
    }
    void enqueueSnapshotTask(async () => {
      try {
        await snapshotStore.clear();
      } catch {
        // info 清空失败静默
      }
    });
  };

  /**
   * 排队按路径祖先目录清理持久化快照：未注册任何根时只影响该子树，
   * 不再整库清空，避免多根工作区互相误删；同批路径的祖先去重后一次落链。
   */
  const enqueueRemovePersistedAncestors = (prefixes: readonly string[]): void => {
    if (!snapshotStore || prefixes.length === 0) {
      return;
    }
    const roots = new Set<string>();
    for (const prefix of prefixes) {
      for (const root of ancestorRootKeys(prefix)) {
        roots.add(root);
      }
    }
    if (roots.size === 0) {
      return;
    }
    void enqueueSnapshotTask(async () => {
      for (const root of roots) {
        try {
          await snapshotStore.removeRoot(root);
        } catch {
          // info 删除失败静默：下次加载按校验结果重建
        }
      }
    });
  };

  /**
   * 尝试加载持久化热快照。
   * 校验根/选项/根 mtime/年龄；加载期间发生失效则丢弃，回退完整遍历。
   */
  const loadWarmSnapshot = async (
    root: string,
    options: WalkRunOptions,
    startGeneration: number,
  ): Promise<WarmSnapshotPayload | null> => {
    if (!snapshotStore) {
      return null;
    }
    const rootMtimeMs = await readRootMtime(root);
    if (rootMtimeMs === null) {
      return null;
    }
    let result: SnapshotLoadResult;
    try {
      result = await snapshotStore.load({
        root,
        options,
        rootMtimeMs,
        // info 深层目录 mtime 逐项读取；目录缺失/不可读返回 null，交由存储层判为不匹配
        dirStat: async (rel) => {
          try {
            const stat = await io.stat(io.join(root, rel));
            return stat.mtimeMs;
          } catch {
            return null;
          }
        },
      });
    } catch {
      return null;
    }
    if (result.status !== 'warm' || !result.snapshot) {
      return null;
    }
    if (cache.generation !== startGeneration) {
      return null;
    }
    return {
      entries: result.snapshot.entries.map((entry) => ({ ...entry })),
      truncated: result.snapshot.truncated,
    };
  };

  /**
   * 解析失效目标：找出所有「根覆盖该路径」的已注册遍历组合；根内路径折算为待重走子树。
   * 路径等于根时视为整根重建。
   */
  const resolveRefreshTargets = (prefix: string): RefreshTarget[] => {
    // info 保留事件路径原始大小写：子树前缀用于拼接回真实路径
    const targetPath = canonicalRootPath(prefix);
    const out: RefreshTarget[] = [];
    for (const combos of combosByRoot.values()) {
      for (const [cacheKey, combo] of combos) {
        const rootPath = canonicalRootPath(combo.root);
        if (pathsEqual(targetPath, rootPath)) {
          out.push({ root: combo.root, options: combo.options, cacheKey, absDir: null });
          continue;
        }
        if (!pathUnderOrEqual(targetPath, rootPath)) {
          continue;
        }
        const rel = targetPath.slice(rootPath.length + 1);
        const slash = rel.lastIndexOf('/');
        const parentRel = slash < 0 ? '' : rel.slice(0, slash);
        out.push({
          root: combo.root,
          options: combo.options,
          cacheKey,
          absDir: parentRel === '' ? null : io.join(combo.root, parentRel),
        });
      }
    }
    return out;
  };

  /**
   * 单子树增量刷新：命中缓存且未截断时，只重走变更目录子树并原位替换该子树条目；
   * 截断快照、带 gitignore 级联或读失败时回退整根重建（正确性优先）。
   */
  const refreshSubtree = async (root: string, options: WalkRunOptions, absDir: string): Promise<void> => {
    const before = cache.lookup(root, options as WalkOptions);
    if (!before.hit || !before.value) {
      // info 无内存快照可做增量：同步清理持久化快照，防下次启动加载陈旧数据
      await removePersistedSnapshotNow(root, options);
      return;
    }
    if (before.truncated || options.gitignore) {
      cache.deleteEntry(root, options as WalkOptions);
      schedulePrewarm(root);
      await removePersistedSnapshotNow(root, options);
      return;
    }
    const parentRel = relFromRoot(root, absDir);
    if (!parentRel) {
      cache.deleteEntry(root, options as WalkOptions);
      schedulePrewarm(root);
      await removePersistedSnapshotNow(root, options);
      return;
    }
    // info 先固定基线值：await 期间快照可能被替换，合并只基于本次观测
    const baseEntries = before.value;
    let fresh: CollectedEntry[];
    try {
      // info 去掉流式回调：增量刷新只回填快照，不重复触达历史消费者
      const refreshOptions: WalkRunOptions = { ...options, onEntries: undefined };
      fresh = await walkWorkspace(absDir, refreshOptions, io);
    } catch {
      cache.deleteEntry(root, options as WalkOptions);
      schedulePrewarm(root);
      await removePersistedSnapshotNow(root, options);
      return;
    }
    const after = cache.lookup(root, options as WalkOptions);
    // info 指纹变化说明期间已被整体重建/替换，放弃本次合并，避免回退他人结果
    if (!after.hit || !after.value || after.fingerprint !== before.fingerprint) {
      return;
    }
    // info 盘符根下沿用磁盘真实大小写，替换子树时不因大小写差异留下重复条目
    const caseInsensitive = isWindowsDrivePath(canonicalRootPath(root));
    const canonicalParent = canonicalizeRelPrefix(baseEntries, parentRel, caseInsensitive);
    const kept = baseEntries.filter((entry) => !relUnderOrEqual(entry.rel, canonicalParent, caseInsensitive));
    const prefixed = fresh.map((entry) => ({ ...entry, rel: `${canonicalParent}/${entry.rel}` }));
    const merged = kept.concat(prefixed);
    const replaced = cache.replaceValue(root, options as WalkOptions, merged, estimateBytes(merged), {
      truncated: false,
      fingerprint: computeFingerprint(root, options, merged),
    });
    // info 增量结果同步落盘：查询等待刷新结束时持久化也已更新，索引与磁盘一致
    if (replaced) {
      await persistSnapshotNow(root, options, merged, false);
    }
  };

  /** 启动（或续跑）某缓存键的刷新队列：循环取用待重走子树，期间新增目标自动并入 */
  const runRefresh = async (cacheKey: string, state: PendingRefresh): Promise<void> => {
    try {
      // info 先让出微任务：合并同一次事件里先后到达的多条路径
      await Promise.resolve();
      for (;;) {
        if (state.full) {
          cache.deleteEntry(state.root, state.options as WalkOptions);
          schedulePrewarm(state.root);
          await removePersistedSnapshotNow(state.root, state.options);
          return;
        }
        const next = state.dirs.values().next();
        if (next.done) {
          return;
        }
        state.dirs.delete(next.value);
        await refreshSubtree(state.root, state.options, next.value);
      }
    } finally {
      pendingRefresh.delete(cacheKey);
    }
  };

  /** 登记一次子树刷新（同键合并、有界队列；整根/带 gitignore 时退化为整根重建） */
  const scheduleRefresh = (target: RefreshTarget): void => {
    // info 根级变更或带 gitignore 级联时子树语义不可靠，回退整根重建
    if (!target.absDir || target.options.gitignore) {
      cache.deleteEntry(target.root, target.options as WalkOptions);
      schedulePrewarm(target.root);
      enqueueRemovePersistedSnapshot(target.root, target.options);
      return;
    }
    let state = pendingRefresh.get(target.cacheKey);
    if (!state) {
      state = {
        root: target.root,
        options: target.options,
        dirs: new Set<string>(),
        full: false,
        promise: null,
      };
      pendingRefresh.set(target.cacheKey, state);
    }
    state.dirs.add(target.absDir);
    if (state.dirs.size > MAX_PENDING_SUBTREES) {
      state.full = true;
    }
    if (!state.promise) {
      state.promise = runRefresh(target.cacheKey, state);
    }
  };

  /** 记录组合到预热注册表（根与组合均 LRU 收口容量） */
  const rememberCombination = (root: string, options: WalkRunOptions): void => {
    const rootKey = normalizeRootKey(root);
    let combos = combosByRoot.get(rootKey);
    if (combos) {
      // info 触碰刷新 LRU 顺序
      combosByRoot.delete(rootKey);
    } else {
      combos = new Map();
    }
    combosByRoot.set(rootKey, combos);
    while (combosByRoot.size > MAX_PREWARM_ROOTS) {
      const oldest = combosByRoot.keys().next();
      if (oldest.done) {
        break;
      }
      combosByRoot.delete(oldest.value);
      // info 被淘汰根不再预热：顺带清掉其已排定的定时器
      const evictedTimer = prewarmTimers.get(oldest.value);
      if (evictedTimer) {
        clearTimeout(evictedTimer);
        prewarmTimers.delete(oldest.value);
      }
    }
    const optionsKey = computeWalkCacheKey(root, options as WalkOptions);
    combos.delete(optionsKey);
    combos.set(optionsKey, { root, options });
    while (combos.size > MAX_PREWARM_COMBOS) {
      const oldest = combos.keys().next();
      if (oldest.done) {
        break;
      }
      combos.delete(oldest.value);
    }
  };

  /** 取条目（命中缓存或遍历回填；同键并发共享在途遍历） */
  const collect = async (root: string, options: WalkRunOptions): Promise<CollectedEntry[]> => {
    rememberCombination(root, options);
    // info 先等在途子树刷新落盘，避免读到半更新快照；刷新失败不阻断查询
    const pending = pendingRefresh.get(computeWalkCacheKey(root, options as WalkOptions));
    if (pending?.promise) {
      try {
        await pending.promise;
      } catch {
        // info 刷新异常已在其内部回退整根重建，这里仅静默等待结束
      }
    }
    const cached = cache.lookup(root, options as WalkOptions);
    if (cached.hit && cached.value) {
      // info 空结果再校验：首次扫描目录尚空、随后文件出现；年龄未达标直接复用，达标则未受缓存约束重跑
      if (cached.value.length > 0 || cached.ageMs < EMPTY_RECHECK_MS) {
        return cached.value;
      }
    }
    const cacheKey = computeWalkCacheKey(root, options as WalkOptions);
    const existing = inFlight.get(cacheKey);
    // info 仅在代际一致时复用：失效后的新查询必须重走，否则会拿到失效前启动的陈旧快照
    if (existing && existing.generation === cache.generation) {
      return existing.promise;
    }
    // info 记录起始代际：热加载/遍历期间若发生 invalidate，则丢弃回填（防陈旧快照）
    const startGeneration = cache.generation;
    const task = (async (): Promise<CollectedEntry[]> => {
      building.add(cacheKey);
      try {
        // info 未挂载持久化时保持同步起步（与原遍历时序一致）；挂载后先尝试热快照
        const warm = snapshotStore ? await loadWarmSnapshot(root, options, startGeneration) : null;
        if (warm) {
          cache.store(root, options as WalkOptions, warm.entries, estimateBytes(warm.entries), startGeneration, {
            truncated: warm.truncated,
            fingerprint: computeFingerprint(root, options, warm.entries),
          });
          return warm.entries;
        }
        const entries = await walkWorkspace(root, options, io);
        // info 达到文件上限视为截断快照：内容可能不完整，不可做子树增量
        const truncated = options.maxFiles !== Number.POSITIVE_INFINITY && entries.length >= options.maxFiles;
        cache.store(root, options as WalkOptions, entries, estimateBytes(entries), startGeneration, {
          truncated,
          fingerprint: computeFingerprint(root, options, entries),
        });
        // info 仅在代际未变时落盘，避免把失效前启动的陈旧结果写回磁盘
        if (cache.generation === startGeneration) {
          enqueuePersistSnapshot(root, options, entries, truncated);
        }
        return entries;
      } finally {
        // info 归属守卫：同代际同键不会并行两条遍历，代际一致即代表条目仍属于本次遍历
        const current = inFlight.get(cacheKey);
        if (current?.generation === startGeneration) {
          inFlight.delete(cacheKey);
          building.delete(cacheKey);
        }
      }
    })();
    inFlight.set(cacheKey, { generation: startGeneration, promise: task });
    return task;
  };

  /**
   * 失效后调度后台预热：命中已注册组合的根各自尾部去抖（连续事件流自然推迟重走，
   * 数据持续变化时不浪费全树扫描）；预热共享在途单飞，失败静默不阻断。
   */
  const schedulePrewarm = (prefix?: string): void => {
    const target = prefix ? normalizeRootKey(prefix) : undefined;
    for (const [rootKey, combos] of combosByRoot) {
      // info 匹配语义与 cache.invalidate 一致：无前缀全根；有前缀时根等于前缀或为其祖先
      if (target && target !== rootKey && !target.startsWith(`${rootKey}/`)) {
        continue;
      }
      const existing = prewarmTimers.get(rootKey);
      if (existing) {
        clearTimeout(existing);
      }
      const timer = setTimeout(() => {
        prewarmTimers.delete(rootKey);
        // info 先快照再遍历：collect 会同步触碰（删后重插）注册表，直接迭代 Map 会死循环
        for (const combo of [...combos.values()]) {
          // info 后台重走回填（命中缓存/在途单飞会短路）；失败静默
          void collect(combo.root, combo.options).catch(() => {});
        }
      }, PREWARM_DELAY_MS);
      // info 不阻塞进程退出（测试 fake timer 可能无 unref）
      (timer as { unref?: () => void }).unref?.();
      prewarmTimers.set(rootKey, timer);
    }
  };

  /** 批量失效实现：按目标路径做子树增量刷新，同一根下多路径合并 */
  const invalidateManyPaths = (prefixes: readonly string[]): void => {
    if (prefixes.length === 0) {
      return;
    }
    const targets: RefreshTarget[] = [];
    // info 以折叠大小写后的根键去重，但解析子树仍用原始事件路径保留真实大小写
    const seen = new Set<string>();
    for (const prefix of prefixes) {
      const key = normalizeRootKey(prefix);
      if (seen.has(key)) {
        continue;
      }
      seen.add(key);
      targets.push(...resolveRefreshTargets(prefix));
    }
    if (targets.length === 0) {
      // info 本次进程尚未注册任何根：按路径祖先清理对应子树快照，避免多根误删其他根
      if (combosByRoot.size === 0) {
        enqueueRemovePersistedAncestors(prefixes);
      }
      return;
    }
    // info 递增代际：作废失效前启动的在途整树遍历，防其回填陈旧快照
    cache.markStale();
    for (const target of targets) {
      scheduleRefresh(target);
    }
  };

  return {
    async list(root, options) {
      return projectFilePaths(await collect(normalizeRootKey(root), options));
    },
    async listWithMtime(root, options) {
      return projectFileEntriesWithMtime(await collect(normalizeRootKey(root), options));
    },
    status(root) {
      // info 键为「根 + \u0001 + 选项」：以分隔符边界匹配，避免 /ws 误配 /ws-other
      const rootKey = normalizeRootKey(root);
      return [...building].some((key) => key.startsWith(`${rootKey}\u0001`)) ? 'building' : 'ready';
    },
    invalidate(prefix) {
      if (!prefix) {
        // info 无目标清空全部，并调度全部已注册组合的整树预热
        cache.invalidate();
        schedulePrewarm();
        enqueueClearPersistedSnapshots();
        return;
      }
      invalidateManyPaths([prefix]);
    },
    rebaseRoot(recordedRoot, currentRoot) {
      const from = normalizeRootKey(recordedRoot);
      const to = normalizeRootKey(currentRoot);
      const result = cache.rebaseRoot(from, to);
      if (!result.rebuilt) {
        return false;
      }
      // info 旧根的预热登记与定时器作废：目录已迁移，重走旧根没有意义
      const previousKey = normalizeRootKey(from);
      combosByRoot.delete(previousKey);
      const pendingTimer = prewarmTimers.get(previousKey);
      if (pendingTimer) {
        clearTimeout(pendingTimer);
        prewarmTimers.delete(previousKey);
      }
      // info 旧根快照作废：目录已迁移，旧根文件清单不可复用
      enqueueRemovePersistedRoot(from);
      // info 新根按既有遍历组合后台预热（未消费过则等首次查询自然遍历）
      schedulePrewarm(to);
      return true;
    },
    invalidateMany(prefixes) {
      invalidateManyPaths(prefixes);
    },
    flush() {
      return persistChain;
    },
  };
}
