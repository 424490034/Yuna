// info 设置类 JSON 文件磁盘读取缓存：按 mtime + 字节数判定陈旧，避免每次读取都重复解析
import fs from 'node:fs';
import type { Stats } from 'node:fs';

// info 单个文件的缓存条目
interface SettingsDiskCacheEntry {
  // info 上次读取时的文件修改时间（毫秒）
  mtimeMs: number;
  // info 上次读取时的文件字节数
  size: number;
  // info 解析后的根对象（解析失败或根节点非对象时为 undefined）
  parsed: Record<string, unknown> | undefined;
}

// info 文件路径 → 缓存条目
const diskCache = new Map<string, SettingsDiskCacheEntry>();

/** 判断值是否为普通对象（排除数组与 null） */
function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * 读取 JSON 文件根对象（带 mtime + 字节数缓存）。
 * 文件不存在或内容非法时返回 undefined；mtime/size 未变化时复用上次解析结果，避免重复解析。
 */
export function readJsonFileWithMtimeCache(filePath: string): Record<string, unknown> | undefined {
  let stat: Stats;
  try {
    stat = fs.statSync(filePath);
  } catch {
    // info 文件不存在或不可访问：视为无磁盘数据
    return undefined;
  }
  const cached = diskCache.get(filePath);
  if (cached && cached.mtimeMs === stat.mtimeMs && cached.size === stat.size) {
    // info mtime/size 均未变化：磁盘内容未变，直接复用解析结果
    return cached.parsed;
  }
  let parsed: Record<string, unknown> | undefined;
  try {
    const raw = JSON.parse(fs.readFileSync(filePath, 'utf-8')) as unknown;
    parsed = isPlainObject(raw) ? raw : undefined;
  } catch {
    // info 解析失败按无磁盘数据处理，保证调用方可回退内存实例
    parsed = undefined;
  }
  diskCache.set(filePath, { mtimeMs: stat.mtimeMs, size: stat.size, parsed });
  return parsed;
}

/** 使单个或全部文件缓存失效（设置写入落盘后调用，避免同尺寸同毫秒误命中） */
export function invalidateJsonFileCache(filePath?: string): void {
  if (filePath) {
    diskCache.delete(filePath);
    return;
  }
  diskCache.clear();
}

/** 清空磁盘读取缓存（测试用） */
export function resetSettingsDiskCacheForTests(): void {
  diskCache.clear();
}
