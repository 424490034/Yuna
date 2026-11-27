/**
 * atImportStringBlockReader — 规则文件 @import 字符串块加载器（有界 LRU）。
 *
 * 语义：
 * - 命中即刷新 LRU 次序，容量上限 256，超限淘汰最久未使用条目；
 * - 缺失/不可读也缓存 null，避免同一轮展开对同一路径重复读盘；
 * - 读取函数可注入，默认同步读取本地文件系统。
 */

import fs from 'node:fs';

/** 字符串块加载缓存容量上限（条目数） */
export const AT_IMPORT_READER_CACHE_MAX = 256;

/** 字符串块加载器操作面 */
export interface StringBlockReader {
  /** 读取字符串块（命中缓存或回落底层读取） */
  read: (absPath: string) => string | null;
  /** 当前缓存条目数 */
  cacheSize: () => number;
  /** 清空缓存 */
  clear: () => void;
}

/** 缺省底层读取：同步读取 UTF-8；缺失/不可读返回 null */
function readFileUncached(absPath: string): string | null {
  try {
    return fs.readFileSync(absPath, 'utf-8');
  } catch {
    return null;
  }
}

/**
 * 创建带 LRU 缓存的字符串块加载器。
 * @param baseReader 底层读取（缺省真实文件系统）
 * @param maxEntries 容量上限（缺省 AT_IMPORT_READER_CACHE_MAX）
 */
export function createStringBlockReader(
  baseReader: (absPath: string) => string | null = readFileUncached,
  maxEntries: number = AT_IMPORT_READER_CACHE_MAX,
): StringBlockReader {
  const cache = new Map<string, string | null>();
  const limit = Math.max(1, Math.floor(maxEntries));
  return {
    read(absPath: string): string | null {
      // info 命中：删除后重插到队尾，维持 LRU 访问序
      if (cache.has(absPath)) {
        const cached = cache.get(absPath) ?? null;
        cache.delete(absPath);
        cache.set(absPath, cached);
        return cached;
      }
      const value = baseReader(absPath);
      cache.set(absPath, value);
      // info 超限：Map 首项即最久未使用条目
      if (cache.size > limit) {
        const oldest = cache.keys().next().value;
        if (oldest !== undefined) {
          cache.delete(oldest);
        }
      }
      return value;
    },
    cacheSize: (): number => cache.size,
    clear: (): void => cache.clear(),
  };
}

/** 进程级缺省加载器（规则展开复用同一缓存） */
const defaultReader = createStringBlockReader();

/** 缺省字符串块读取函数 */
export const defaultAtImportReader = defaultReader.read;

/** 清空缺省加载器缓存（文件监听失效或测试隔离时使用） */
export function clearAtImportReaderCache(): void {
  defaultReader.clear();
}
