/**
 * Gateway 预启动维护缓存
 *
 * 基于 app 版本 + 配置签名的缓存键，避免每次启动都执行耗时的维护操作
 * 仅当缓存键变化（版本升级、配置变更）时才重新执行
 *
 */
import { app } from 'electron';
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join } from 'node:path';

const CACHE_SCHEMA_VERSION = 1;
const CACHE_FILE_NAME = 'gateway-prelaunch-maintenance-cache.json';

export type PrelaunchMaintenanceTaskName =
  'plugin-maintenance' | 'runtime-deps-cleanup' | 'skills-symlink-cleanup';

export interface PrelaunchMaintenanceRunResult {
  executed: boolean;
  reason: 'cache-hit' | 'cache-miss' | 'cache-unavailable' | 'task-failed';
}

type CacheKeyInput = string | (() => string);
type MaintenanceTask = () => void | boolean;

interface CacheEntry {
  key: string;
  updatedAt: string;
}

interface CacheFile {
  schemaVersion: number;
  tasks: Partial<Record<PrelaunchMaintenanceTaskName, CacheEntry>>;
}

/** 获取默认缓存文件路径 */
function getDefaultCachePath(): string {
  return join(app.getPath('userData'), CACHE_FILE_NAME);
}

/** 创建空缓存 */
function emptyCache(): CacheFile {
  return {
    schemaVersion: CACHE_SCHEMA_VERSION,
    tasks: {},
  };
}

/** 读取缓存文件 */
function readCache(cachePath: string): CacheFile | null {
  try {
    if (!existsSync(cachePath)) return emptyCache();
    const parsed = JSON.parse(readFileSync(cachePath, 'utf-8')) as CacheFile;
    if (parsed.schemaVersion !== CACHE_SCHEMA_VERSION || !parsed.tasks) {
      return emptyCache();
    }
    return parsed;
  } catch {
    return null;
  }
}

/** 写入缓存文件 */
function writeCache(cachePath: string, cache: CacheFile): boolean {
  try {
    mkdirSync(dirname(cachePath), { recursive: true });
    writeFileSync(cachePath, `${JSON.stringify(cache, null, 2)}\n`, 'utf-8');
    return true;
  } catch {
    return false;
  }
}

/** 稳定 JSON 序列化（键排序） */
export function stableJson(value: unknown): string {
  if (value == null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) {
    return `[${value.map((item) => stableJson(item)).join(',')}]`;
  }
  const entries = Object.entries(value as Record<string, unknown>)
    .sort(([left], [right]) => left.localeCompare(right))
    .map(
      ([key, entryValue]) => `${JSON.stringify(key)}:${stableJson(entryValue)}`,
    );
  return `{${entries.join(',')}}`;
}

/** 路径签名（类型 + mtime + size） */
export function pathSignature(p: string): string {
  try {
    const s = statSync(p);
    return `${s.isDirectory() ? 'dir' : 'file'}:${Math.round(s.mtimeMs)}:${s.size}`;
  } catch {
    return 'missing';
  }
}

/** 目录子项签名 */
export function directoryChildrenSignature(
  dirPath: string,
  maxEntries = 200,
): string {
  try {
    const entries = readdirSync(dirPath, {
      withFileTypes: true,
      encoding: 'utf8',
    })
      .sort((left, right) => left.name.localeCompare(right.name))
      .slice(0, maxEntries)
      .map((entry) => {
        const childPath = join(dirPath, entry.name);
        return [
          entry.name,
          entry.isDirectory()
            ? 'dir'
            : entry.isSymbolicLink()
              ? 'symlink'
              : 'file',
          pathSignature(childPath),
        ].join(':');
      });
    return stableJson(entries);
  } catch {
    return 'missing';
  }
}

/** 构建预启动维护缓存键 */
export function buildPrelaunchMaintenanceCacheKey(
  parts: Record<string, unknown>,
): string {
  return stableJson({
    schemaVersion: CACHE_SCHEMA_VERSION,
    ...parts,
  });
}

/** 运行缓存的预启动维护任务 */
export function runCachedPrelaunchMaintenanceTask(
  taskName: PrelaunchMaintenanceTaskName,
  cacheKey: CacheKeyInput,
  task: MaintenanceTask,
  options: { cachePath?: string } = {},
): PrelaunchMaintenanceRunResult {
  const readCacheKey = (): string =>
    typeof cacheKey === 'function' ? cacheKey() : cacheKey;
  const cachePath = options.cachePath ?? getDefaultCachePath();
  const cache = readCache(cachePath);
  if (!cache) {
    task();
    return { executed: true, reason: 'cache-unavailable' };
  }

  let initialCacheKey: string;
  try {
    initialCacheKey = readCacheKey();
  } catch {
    task();
    return { executed: true, reason: 'cache-unavailable' };
  }

  if (cache.tasks[taskName]?.key === initialCacheKey) {
    return { executed: false, reason: 'cache-hit' };
  }

  const taskResult = task();
  if (taskResult === false) {
    return { executed: true, reason: 'task-failed' };
  }
  let finalCacheKey: string;
  try {
    finalCacheKey = readCacheKey();
  } catch {
    return { executed: true, reason: 'cache-unavailable' };
  }
  cache.tasks[taskName] = {
    key: finalCacheKey,
    updatedAt: new Date().toISOString(),
  };
  writeCache(cachePath, cache);
  return { executed: true, reason: 'cache-miss' };
}
