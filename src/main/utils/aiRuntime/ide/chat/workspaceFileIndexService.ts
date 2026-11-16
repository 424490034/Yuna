/**
 * workspaceFileIndexService — 工作区文件索引服务（主进程）。
 *
 * 组合遍历缓存与遍历核心，作为工作区文件清单的单一来源：
 * - `list` 命中缓存直接返回，未命中异步遍历并回填（非阻塞）；同键并发共享一次遍历（在途单飞）；
 * - 写/删/重命名后 `invalidate(prefix)` 精确失效，并按最近消费过的遍历组合后台去抖预热，
 *   下一轮查询直接命中热缓存（写后全树重走从关键路径移到后台）；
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
  /** 失效：按根前缀丢弃缓存（无参数清空），并按既有遍历组合调度后台预热 */
  invalidate(prefix?: string): void;
  /** 迁移重建：会话目录缺失/移动后重建索引；同目录不重建，同一迁移只重建一次 */
  rebaseRoot(recordedRoot: string, currentRoot: string): boolean;
  /** 批量失效：一次匹配多个路径前缀，避免逐路径重复调度预取 */
  invalidateMany(prefixes: readonly string[]): void;
}

/** 空结果再校验的最小缓存年龄（毫秒）：覆盖「首次扫描时目录尚空、随后文件出现」 */
const EMPTY_RECHECK_MS = 200;

/** 写后预热延迟（毫秒；长于文件监听 400ms 去抖，把写工具与监听的二次失效合并为一次重走） */
const PREWARM_DELAY_MS = 500;

/** 预热的根记录上限（LRU；防长会话增长） */
const MAX_PREWARM_ROOTS = 8;

/** 每根预热的遍历组合上限（LRU） */
const MAX_PREWARM_COMBOS = 3;

/** 规范化根键（正斜杠 + 去尾斜杠） */
function normalizeRootKey(root: string): string {
  return root.replace(/\\/g, '/').replace(/\/+$/, '');
}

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
  /** 在途遍历（同键并发共享一次 walk；消费者与预热共用）；携带起始代际以拒绝跨失效复用 */
  const inFlight = new Map<string, { generation: number; promise: Promise<CollectedEntry[]> }>();
  /** 最近消费过的 (根, 遍历选项) 组合（预热注册表；有界 LRU） */
  const combosByRoot = new Map<string, Map<string, { root: string; options: WalkRunOptions }>>();
  /** 每根预热去抖定时器 */
  const prewarmTimers = new Map<string, ReturnType<typeof setTimeout>>();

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
    const walk = (async (): Promise<CollectedEntry[]> => {
      building.add(cacheKey);
      // info 记录起始代际：遍历期间若发生 invalidate，则丢弃回填（防陈旧快照）
      const startGeneration = cache.generation;
      try {
        const entries = await walkWorkspace(root, options, io);
        cache.store(root, options as WalkOptions, entries, estimateBytes(entries), startGeneration);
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
    inFlight.set(cacheKey, { generation: cache.generation, promise: walk });
    return walk;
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

  return {
    async list(root, options) {
      return projectFilePaths(await collect(root, options));
    },
    async listWithMtime(root, options) {
      return projectFileEntriesWithMtime(await collect(root, options));
    },
    status(root) {
      // info 键为「根 + \u0001 + 选项」：以分隔符边界匹配，避免 /ws 误配 /ws-other
      const rootKey = normalizeRootKey(root);
      return [...building].some((key) => key.startsWith(`${rootKey}\u0001`)) ? 'building' : 'ready';
    },
    invalidate(prefix) {
      cache.invalidate(prefix);
      schedulePrewarm(prefix);
    },
    rebaseRoot(recordedRoot, currentRoot) {
      const result = cache.rebaseRoot(recordedRoot, currentRoot);
      if (!result.rebuilt) {
        return false;
      }
      // info 旧根的预热登记与定时器作废：目录已迁移，重走旧根没有意义
      const previousKey = normalizeRootKey(recordedRoot);
      combosByRoot.delete(previousKey);
      const pendingTimer = prewarmTimers.get(previousKey);
      if (pendingTimer) {
        clearTimeout(pendingTimer);
        prewarmTimers.delete(previousKey);
      }
      // info 新根按既有遍历组合后台预热（未消费过则等首次查询自然遍历）
      schedulePrewarm(currentRoot);
      return true;
    },
    invalidateMany(prefixes) {
      if (prefixes.length === 0) {
        return;
      }
      cache.invalidateMany(prefixes);
      // info 同一根下的多个路径共用一次去抖预热（schedulePrewarm 会重置同根定时器）
      for (const prefix of new Set(prefixes)) {
        schedulePrewarm(prefix);
      }
    },
  };
}
