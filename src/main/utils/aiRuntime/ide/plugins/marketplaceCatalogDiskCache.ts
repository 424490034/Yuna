/**
 * marketplaceCatalogDiskCache — 市场清单解析快照的磁盘 LRU 缓存。
 *
 * 说明：
 *   - 按清单路径哈希落盘，重启后清单文件戳未变可直接复用解析结果，跳过 worker 解析；
 *   - 目录内条目数超过上限按最后访问时间淘汰最旧条目；
 *   - 任何磁盘读写异常静默忽略，不影响主流程。
 */
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { app } from 'electron';
import type { MarketplaceCatalogSnapshot } from './marketplaceCatalogCache';

/** 磁盘缓存默认条目上限 */
export const MAX_MARKETPLACE_CATALOG_DISK_ENTRIES = 16;

/** 磁盘快照存储结构 */
interface DiskSnapshotRecord {
  /** 清单文件戳 */
  stamp: string;
  /** 市场描述 */
  description: string | null;
  /** 归一后的条目 */
  entries: MarketplaceCatalogSnapshot['entries'];
  /** 错误码 */
  error: string | null;
}

/** 磁盘缓存实例 */
export interface MarketplaceCatalogDiskCache {
  /** 读取命中快照（戳不一致返回 null） */
  read(manifestPath: string, stamp: string): MarketplaceCatalogSnapshot | null;
  /** 写入快照并执行 LRU 淘汰 */
  write(snapshot: MarketplaceCatalogSnapshot): void;
  /** 清空全部磁盘快照 */
  clear(): void;
}

/** 磁盘缓存配置 */
export interface MarketplaceCatalogDiskCacheOptions {
  /** 缓存目录绝对路径 */
  dir: string;
  /** 条目上限 */
  maxEntries?: number;
}

/** 缓存文件名（清单路径哈希） */
function snapshotFileName(manifestPath: string): string {
  const hash = createHash('sha1').update(path.resolve(manifestPath)).digest('hex').slice(0, 16);
  return `${hash}.json`;
}

/**
 * 创建磁盘 LRU 缓存实例
 *
 * @param options 缓存目录与条目上限
 * @returns 磁盘缓存实例
 */
export function createMarketplaceCatalogDiskCache(
  options: MarketplaceCatalogDiskCacheOptions,
): MarketplaceCatalogDiskCache {
  // 缓存目录绝对路径
  const dir = path.resolve(options.dir);
  // 条目上限
  const maxEntries = Math.max(1, Math.floor(options.maxEntries ?? MAX_MARKETPLACE_CATALOG_DISK_ENTRIES));

  /** 删除最旧条目直至容量符合上限 */
  const evictOverflow = (keepFile: string): void => {
    let names: string[];
    try {
      names = fs.readdirSync(dir).filter((name) => name.endsWith('.json'));
    } catch {
      return;
    }
    while (names.length > maxEntries) {
      let oldestName: string | null = null;
      let oldestTime = Number.POSITIVE_INFINITY;
      for (const name of names) {
        if (name === keepFile) {
          continue;
        }
        try {
          const stat = fs.statSync(path.join(dir, name));
          if (stat.mtimeMs < oldestTime) {
            oldestTime = stat.mtimeMs;
            oldestName = name;
          }
        } catch {
          // 条目已消失，跳过
        }
      }
      if (!oldestName) {
        break;
      }
      try {
        fs.rmSync(path.join(dir, oldestName), { force: true });
      } catch {
        // 删除失败保留，下次再试
      }
      names = names.filter((name) => name !== oldestName);
    }
  };

  return {
    // 读取命中快照
    read(manifestPath: string, stamp: string): MarketplaceCatalogSnapshot | null {
      const file = path.join(dir, snapshotFileName(manifestPath));
      try {
        const raw = fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '');
        const record = JSON.parse(raw) as DiskSnapshotRecord;
        if (!record || record.stamp !== stamp || !Array.isArray(record.entries)) {
          return null;
        }
        // 触碰文件时间戳，标记为最近使用
        const now = new Date();
        fs.utimesSync(file, now, now);
        return {
          manifestPath: path.resolve(manifestPath),
          stamp,
          description: typeof record.description === 'string' ? record.description : null,
          entries: record.entries,
          error: typeof record.error === 'string' ? record.error : null,
        };
      } catch {
        return null;
      }
    },
    // 写入快照
    write(snapshot: MarketplaceCatalogSnapshot): void {
      try {
        fs.mkdirSync(dir, { recursive: true });
        const file = path.join(dir, snapshotFileName(snapshot.manifestPath));
        const record: DiskSnapshotRecord = {
          stamp: snapshot.stamp,
          description: snapshot.description,
          entries: snapshot.entries,
          error: snapshot.error,
        };
        fs.writeFileSync(file, JSON.stringify(record), 'utf8');
        evictOverflow(path.basename(file));
      } catch {
        // 磁盘缓存失败不影响解析结果
      }
    },
    // 清空磁盘缓存
    clear(): void {
      try {
        for (const name of fs.readdirSync(dir)) {
          if (name.endsWith('.json')) {
            fs.rmSync(path.join(dir, name), { force: true });
          }
        }
      } catch {
        // 目录不存在或不可读时静默跳过
      }
    },
  };
}

/**
 * 取得默认磁盘缓存（userData 下独立目录）
 *
 * @returns 磁盘缓存实例；userData 不可用时为 null
 */
export function getDefaultMarketplaceCatalogDiskCache(): MarketplaceCatalogDiskCache | null {
  try {
    const dir = path.join(app.getPath('userData'), 'yuna-plugin-marketplace-catalog-cache');
    return createMarketplaceCatalogDiskCache({ dir });
  } catch {
    return null;
  }
}
