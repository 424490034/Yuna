/**
 * 工作区符号搜索：持久增量索引 + 有界查询缓存 + fs IO 装配。
 * 索引按 mtime/size/内容指纹增量维护，查询结果与索引变更同步失效。
 */

import path from 'node:path';
import fs from 'node:fs/promises';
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
  createSymbolQueryCache,
  type SymbolQueryCache,
} from '../../../aiRuntime/ide/chat/symbolQueryCacheCore';

export { MAX_SYMBOL_HITS, DEFAULT_MAX_SYMBOL_FILES };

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
  const store = deps.store ?? createSymbolIndexStore({ maxFiles });
  const queryCache = deps.queryCache ?? createSymbolQueryCache();
  return {
    search: async (root, query, limit) => {
      const keyword = query.trim();
      if (!keyword) {
        return [];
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
  return defaultRuntime.search(root, query, limit);
}

/** 清空符号索引缓存（重置 IDE 数据目录用） */
export function clearSymbolIndexStore(): void {
  defaultRuntime.clear();
}
