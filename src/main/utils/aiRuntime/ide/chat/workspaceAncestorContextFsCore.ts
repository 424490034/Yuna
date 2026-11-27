/**
 * workspaceAncestorContextFsCore — 祖先上下文默认同步读取器（mtime/size 签名失效）。
 *
 * 读取命中时按内容变更签名复用，写后 mtime 变化即重读，避免每回合全量读取；
 * 缓存容量有界（LRU 淘汰最旧），缺失文件不入缓存常驻。
 */

import fs from 'node:fs';

/** fs 读取缓存条目（mtime/size 签名） */
interface FsCacheEntry {
  /** mtime 毫秒 */
  mtimeMs: number;
  /** 文件字节数 */
  size: number;
  /** 文件内容（缺失为 null） */
  content: string | null;
}

/** fs 读取缓存容量上限 */
const FS_READ_CACHE_MAX = 128;

/**
 * 创建基于 mtime/size 签名的同步文件读取器。
 * @returns 读取函数（缺失/非普通文件返回 null）
 */
export function createFsAncestorReader(): (absPath: string) => string | null {
  const cache = new Map<string, FsCacheEntry>();
  return (absPath: string): string | null => {
    let stat: ReturnType<typeof fs.statSync>;
    try {
      stat = fs.statSync(absPath);
    } catch {
      cache.delete(absPath);
      return null;
    }
    const cached = cache.get(absPath);
    if (cached && cached.mtimeMs === stat.mtimeMs && cached.size === stat.size) {
      return cached.content;
    }
    let content: string | null;
    try {
      content = stat.isFile() ? fs.readFileSync(absPath, 'utf-8') : null;
    } catch {
      content = null;
    }
    cache.set(absPath, { mtimeMs: stat.mtimeMs, size: stat.size, content });
    if (cache.size > FS_READ_CACHE_MAX) {
      const oldest = cache.keys().next();
      if (!oldest.done) {
        cache.delete(oldest.value);
      }
    }
    return content;
  };
}
