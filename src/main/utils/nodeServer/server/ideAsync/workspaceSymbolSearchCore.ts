/**
 * 工作区符号搜索：持久增量索引 + 有界查询缓存 + fs IO 装配。
 * 索引按 mtime/size/内容指纹增量维护，查询结果与索引变更同步失效；
 * 索引按根哈希持久化到 userData，查询前先读内存 warm，落盘异步合并。
 */

import path from 'node:path';
import fs from 'node:fs/promises';
import { app } from 'electron';
import { collectFiles } from './workspaceFileListCore';
import {
  DEFAULT_MAX_SYMBOL_FILES,
  MAX_SYMBOL_HITS,
  SYMBOL_FILE_EXTENSIONS,
  collectSymbolsFromIndex,
  createSymbolIndexStore,
  matchSymbolHits,
  resolveSymbolFileLimit,
  type SymbolEntry,
  type SymbolFileStat,
  type SymbolIndexStore,
} from '../../../aiRuntime/ide/chat/symbolIndexCore';
import {
  syncSymbolIndex,
  type SymbolFingerprintMode,
  type SymbolSampleContent,
  type SymbolSampleWindow,
} from '../../../aiRuntime/ide/chat/symbolIndexIncrementalCore';
import {
  SYMBOL_INDEX_PERSIST_DIRNAME,
  createNodeSymbolIndexPersistenceIo,
  createPersistentSymbolIndexStore,
  type PersistentSymbolIndexStore,
  type SymbolIndexPersistenceIo,
} from '../../../aiRuntime/ide/chat/symbolIndexPersistenceCore';
import {
  createSymbolQueryCache,
  type SymbolQueryCache,
} from '../../../aiRuntime/ide/chat/symbolQueryCacheCore';

export { MAX_SYMBOL_HITS, DEFAULT_MAX_SYMBOL_FILES };

/** 符号索引持久化装配（缺省走内存，不可用时调用方可省略） */
export type SymbolIndexPersistenceConfig = {
  /** 持久化根目录（默认 runtime 使用 userData 下 symbol-index） */
  baseDir: string;
  /** 覆盖持久化 IO（默认 node:fs） */
  io?: SymbolIndexPersistenceIo;
  /** 单根持久化文件字节上限 */
  maxPersistBytes?: number;
  /** 持久化文件最长年龄 */
  maxAgeMs?: number;
  /** 持久化文件数量上限 */
  maxRoots?: number;
};

/** 符号搜索运行时依赖（默认走工作区文件索引 + fs，测试可注入内存实现） */
export type SymbolSearchRuntimeDeps = {
  /** 列取工作区文件相对路径 */
  listFiles(root: string): Promise<string[]>;
  /** 读取文件 stat 指纹 */
  stat(absPath: string): Promise<SymbolFileStat>;
  /** 读取文件文本内容 */
  readFile(absPath: string): Promise<string>;
  /** 相对路径拼绝对路径 */
  join(root: string, rel: string): string;
  /** 短读采样（头部 + 尾部）；缺省时采样模式回退全量读盘 */
  readSample?(absPath: string, window: SymbolSampleWindow): Promise<SymbolSampleContent>;
  /** 覆盖索引存储（默认新建） */
  store?: SymbolIndexStore;
  /** 覆盖查询缓存（默认新建） */
  queryCache?: SymbolQueryCache;
  /** 持久化装配（仅未覆盖 store 时生效；不可用则回退内存） */
  persistence?: SymbolIndexPersistenceConfig;
  /** 单根文件上限（默认 DEFAULT_MAX_SYMBOL_FILES，有界防大仓库拖慢） */
  maxFiles?: number;
  /** 降级告警回调（候选文件超出上限时触发，便于日志观测） */
  warn?: (message: string) => void;
  /** 指纹模式（默认 full 保守；sample 启用 stat 未变时的短读采样） */
  fingerprintMode?: SymbolFingerprintMode;
  /** 采样头部字节数（默认核心默认值） */
  sampleHeadBytes?: number;
  /** 采样尾部字节数（默认核心默认值） */
  sampleTailBytes?: number;
};

/** 符号搜索运行时句柄 */
export type SymbolSearchRuntime = {
  /** 搜索符号（空 query 直接空命中） */
  search(root: string, query: string, limit: number): Promise<SymbolEntry[]>;
  /** 清空全部索引与查询缓存（IDE 数据目录重置用） */
  clear(): void;
  /** 等待持久化写入完成 */
  flush(): Promise<void>;
  /** 清理超龄/超大持久化文件（无持久化时空操作） */
  prunePersisted(): Promise<void>;
};

/** 过滤符号扫描目标（仅源码扩展名；上限由同步阶段统一截断并上报） */
function collectSymbolTargets(all: readonly string[]): string[] {
  return all.filter(
    (p) => !p.endsWith('/') && SYMBOL_FILE_EXTENSIONS.has(path.extname(p).toLowerCase()),
  );
}

/** 创建符号搜索运行时（索引/缓存单例由调用方持有） */
export function createSymbolSearchRuntime(deps: SymbolSearchRuntimeDeps): SymbolSearchRuntime {
  // info 存储容量与同步上限保持一致，避免写入淘汰与扫描截断口径不一致
  const maxFiles = resolveSymbolFileLimit(deps.maxFiles);
  // info 仅在未覆盖 store 且提供持久化装配时启用磁盘索引
  const persistentStore: PersistentSymbolIndexStore | undefined =
    !deps.store && deps.persistence
      ? createPersistentSymbolIndexStore({
          baseDir: deps.persistence.baseDir,
          io: deps.persistence.io ?? createNodeSymbolIndexPersistenceIo(),
          maxFiles,
          maxPersistBytes: deps.persistence.maxPersistBytes,
          maxAgeMs: deps.persistence.maxAgeMs,
          maxRoots: deps.persistence.maxRoots,
          onError: (error, scope) =>
            deps.warn?.(`[symbolIndex] 持久化 ${scope} 失败，已回退内存索引：${String(error)}`),
        })
      : undefined;
  const store = deps.store ?? persistentStore ?? createSymbolIndexStore({ maxFiles });
  const queryCache = deps.queryCache ?? createSymbolQueryCache();
  return {
    search: async (root, query, limit) => {
      const keyword = query.trim();
      if (!keyword) {
        return [];
      }
      // info 查询先读内存 warm：已 warm 直接复用内存索引，否则按根哈希读盘加载
      if (persistentStore) {
        await persistentStore.warm(root);
      }
      const files = collectSymbolTargets(await deps.listFiles(root));
      const result = await syncSymbolIndex({
        store,
        root,
        files,
        maxFiles,
        fingerprintMode: deps.fingerprintMode,
        sampleHeadBytes: deps.sampleHeadBytes,
        sampleTailBytes: deps.sampleTailBytes,
        io: {
          stat: deps.stat,
          readFile: deps.readFile,
          join: deps.join,
          readSample: deps.readSample,
        },
      });
      // info 超出上限时明确降级告警（日志可观测），仅扫描前 maxFiles 个文件
      if (result.truncated) {
        deps.warn?.(
          `[symbolIndex] 文件数超上限，已降级扫描 ${result.scanned.length}/${result.totalFiles} 个文件（上限 ${maxFiles}）`,
        );
      }
      // info 索引有任何写入变更即失效该根查询缓存，保证查询与索引一致
      if (result.changed) {
        queryCache.invalidateRoot(root);
      }
      // info 同步完成后合并落盘（内部再合并为单次异步写入）
      if (persistentStore) {
        persistentStore.scheduleSave(root);
      }
      const cached = queryCache.get(root, keyword, limit);
      if (cached) {
        return cached;
      }
      const hits = matchSymbolHits(
        collectSymbolsFromIndex(store.get(root), result.scanned),
        keyword,
        limit,
      );
      queryCache.set(root, keyword, limit, hits);
      return hits;
    },
    clear: () => {
      store.clearAll();
      queryCache.invalidateAll();
    },
    flush: () => persistentStore?.flush() ?? Promise.resolve(),
    prunePersisted: async () => {
      await persistentStore?.prunePersisted();
    },
  };
}

/** 按字节读取文件头部与尾部（短读采样，避免整文件读盘） */
async function readFileSample(absPath: string, window: SymbolSampleWindow): Promise<SymbolSampleContent> {
  const handle = await fs.open(absPath, 'r');
  try {
    const stat = await handle.stat();
    const total = stat.size;
    const headLength = Math.max(0, Math.min(window.headBytes, total));
    const tailLength = Math.max(0, Math.min(window.tailBytes, total));
    /** 读取指定区间字节（EOF 提前结束时返回实际读到的字节） */
    const readRange = async (length: number, position: number): Promise<Buffer> => {
      if (length <= 0) {
        return Buffer.alloc(0);
      }
      const buffer = Buffer.alloc(length);
      const { bytesRead } = await handle.read(buffer, 0, length, position);
      return buffer.subarray(0, bytesRead);
    };
    const headBuffer = await readRange(headLength, 0);
    const tailBuffer = await readRange(tailLength, Math.max(0, total - tailLength));
    return { head: headBuffer.toString('utf8'), tail: tailBuffer.toString('utf8') };
  } finally {
    await handle.close();
  }
}

/** 默认运行时（工作区文件索引 + fs） */
const defaultRuntime = createSymbolSearchRuntime({
  listFiles: (root) => collectFiles(root),
  stat: async (absPath) => {
    const stat = await fs.stat(absPath);
    return { mtimeMs: stat.mtimeMs, size: stat.size };
  },
  readFile: (absPath) => fs.readFile(absPath, 'utf-8'),
  readSample: (absPath, window) => readFileSample(absPath, window),
  join: (root, rel) => path.join(root, rel),
  warn: (message) => console.warn(message),
});
/** 解析默认持久化装配（userData 下 symbol-index；不可用返回 undefined 回退内存） */
function resolveDefaultPersistence(): SymbolIndexPersistenceConfig | undefined {
  try {
    return {
      baseDir: path.join(app.getPath('userData'), SYMBOL_INDEX_PERSIST_DIRNAME),
      io: createNodeSymbolIndexPersistenceIo(),
    };
  } catch (error) {
    console.warn('[symbolIndex] 持久化目录不可用，回退内存索引', error);
    return undefined;
  }
}

/** 默认运行时（首次使用时装配工作区文件索引、fs 与 userData 持久化） */
let defaultRuntime: SymbolSearchRuntime | undefined;

/** 获取默认运行时（懒初始化，避免模块导入期访问 userData） */
function getDefaultRuntime(): SymbolSearchRuntime {
  if (!defaultRuntime) {
    const runtime = createSymbolSearchRuntime({
      listFiles: (root) => collectFiles(root),
      stat: async (absPath) => {
        const info = await fs.stat(absPath);
        return { mtimeMs: info.mtimeMs, size: info.size };
      },
      readFile: (absPath) => fs.readFile(absPath, 'utf-8'),
      join: (root, rel) => path.join(root, rel),
      warn: (message) => console.warn(message),
      persistence: resolveDefaultPersistence(),
    });
    defaultRuntime = runtime;
    // info 启动期后台清理超龄/超大持久化文件（失败不影响查询）
    runtime.prunePersisted().catch((error) => {
      console.warn('[symbolIndex] 持久化清理失败', error);
    });
  }
  return defaultRuntime;
}

/**
 * 搜索工作区符号（轻量文本扫描，无 LSP 依赖）。
 * @param root 工作区根绝对路径
 * @param query 搜索关键词
 * @param limit 返回条数上限
 */
export function searchSymbolsInWorkspace(
  root: string,
  query: string,
  limit: number,
): Promise<SymbolEntry[]> {
  return getDefaultRuntime().search(root, query, limit);
}

/** 清空符号索引缓存（重置 IDE 数据目录用） */
export function clearSymbolIndexStore(): void {
  defaultRuntime?.clear();
}
