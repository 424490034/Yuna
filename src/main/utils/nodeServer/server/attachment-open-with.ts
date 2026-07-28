import { shell } from 'electron';
import { createHash } from 'crypto';

/** 系统打开方式 handler 描述 */
interface SystemOpenHandler {
  id: string;
  name: string;
  iconDataUrl?: string;
  isDefault?: boolean;
}

// 简单缓存：避免短时间内重复查询
const CACHE_TTL_MS = 300_000;
const CACHE_MAX_ENTRIES = 128;
const cache = new Map<string, { handlers: SystemOpenHandler[]; timestamp: number }>();

function cacheKey(filePath: string): string {
  return createHash('sha256').update(filePath).digest('hex');
}

/**
 * 查询文件可用的系统打开方式列表。
 * 当前实现返回系统默认 handler，后续可扩展为查询注册表获取更多 handler。
 */
export async function listOpenHandlers(filePath: string): Promise<SystemOpenHandler[]> {
  const key = cacheKey(filePath);
  const cached = cache.get(key);
  if (cached && Date.now() - cached.timestamp < CACHE_TTL_MS) {
    return cached.handlers;
  }

  // 在 Windows 上返回系统默认 handler
  const handlers: SystemOpenHandler[] = [{ id: 'default', name: '系统默认', isDefault: true }];

  // 清理缓存（LRU 近似）
  if (cache.size >= CACHE_MAX_ENTRIES) {
    const firstKey = cache.keys().next().value;
    if (firstKey) cache.delete(firstKey);
  }
  cache.set(key, { handlers, timestamp: Date.now() });

  return handlers;
}

/**
 * 使用指定 handler 打开文件。
 * 目前仅支持系统默认 handler，通过 shell.openPath 实现。
 */
export async function openFileWith(filePath: string, _handlerId: string): Promise<boolean> {
  try {
    await shell.openPath(filePath);
    return true;
  } catch {
    return false;
  }
}