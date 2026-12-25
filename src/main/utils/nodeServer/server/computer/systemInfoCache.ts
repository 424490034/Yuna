/**
 * systemInfoCache — 系统信息 RPC 的成功结果缓存与并发合流。
 *
 * systeminformation 的硬件查询在 Windows 上会调用 PowerShell/WMI（秒级），
 * 桌面切换或多个窗口同时首屏时容易重复触发；同一查询键只保留一个在途任务，
 * 成功结果在 TTL 内直接复用，失败结果不缓存以便下次重试；
 * TTL 过期后先返回旧值并后台刷新，避免每次过期都让首个页面请求等待秒级查询。
 */

/** 缓存条目 */
interface SystemInfoCacheEntry {
  /** 成功结果 */
  value: unknown;
  /** 过期时间戳（毫秒） */
  expiresAt: number;
}

/** 单次查询参数 */
export interface CachedSystemInfoOptions<T> {
  /** 查询键（同一键共享缓存与在途任务） */
  key: string;
  /** 成功结果缓存时长（毫秒） */
  ttlMs: number;
  /** 真正执行查询的加载函数 */
  loader: () => Promise<T>;
}

/** 成功结果缓存表 */
const resultCache = new Map<string, SystemInfoCacheEntry>();
/** 在途查询表（同一查询键的并发调用合流） */
const pendingLoads = new Map<string, Promise<unknown>>();

/**
 * 读取或加载一份系统信息快照。
 * @param options 查询键、TTL 与加载函数
 * @returns 成功结果（缓存命中时直接返回同一份）
 */
export function getCachedSystemInfo<T>(options: CachedSystemInfoOptions<T>): Promise<T> {
  const { key, ttlMs, loader } = options;
  const cached = resultCache.get(key);
  if (cached && cached.expiresAt > Date.now()) {
    return Promise.resolve(cached.value as T);
  }
  const pending = pendingLoads.get(key);
  if (pending) {
    // info 过期刷新进行中时，旧值仍然可用，先返回旧值避免页面等 WMI
    return cached ? Promise.resolve(cached.value as T) : (pending as Promise<T>);
  }
  const load = loader()
    .then((value) => {
      resultCache.set(key, { value, expiresAt: Date.now() + ttlMs });
      return value;
    })
    .finally(() => {
      pendingLoads.delete(key);
    });
  pendingLoads.set(key, load);
  if (cached) {
    // info 后台刷新失败不产生未处理拒绝，旧快照保留到下次重试
    void load.catch(() => undefined);
    return Promise.resolve(cached.value as T);
  }
  return load;
}

/** 清空系统信息缓存（测试用） */
export function resetSystemInfoCacheForTest(): void {
  resultCache.clear();
  pendingLoads.clear();
}
