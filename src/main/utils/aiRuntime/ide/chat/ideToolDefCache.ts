/**
 * ideToolDefCache — IDE 工具定义层缓存（把「工具定义」构建从每轮一次降为「每线程×指纹一次」）。
 *
 * 设计映射：以线程+输入指纹为键缓存「description + inputSchema」定义产物；
 * 执行器（execute 闭包）仍每轮重建（承载 interaction/中止信号/回调等轮次态）。
 * 指纹覆盖全部定义输入（工作区/线程/交互/模式/目标/工具模式/多根/提示词覆盖），
 * 指纹一致即定义字节一致（护 provider 前缀缓存）；设置或指纹变化时经 clear 联动重建。
 */

/** 缓存容量上限（线程×指纹条目数；超出淘汰最旧，防长驻进程无界增长） */
export const IDE_TOOL_DEF_CACHE_MAX_ENTRIES = 64;

/** 单条目定义缓存：未命中经 build 构建并驻留，命中复用同一对象引用 */
export interface IdeToolDefCache {
  /**
   * 取线程定义（同缓存内同名只构建一次）
   * @param name 定义键名（工具名或内部槽位名）
   * @param build 未命中时的定义工厂
   * @returns 定义产物（驻留复用）
   */
  get<R>(name: string, build: () => R): R;
  /**
   * 取当前工具表面的冻结快照（同表面跨轮复用，表面重建时重新取快照）
   * @param build 表面建立时的快照工厂
   * @returns 冻结快照
   */
  getSurfaceSnapshot<T>(build: () => T): T;
}

/** 线程×指纹定义缓存注册表（插入序即 LRU 旧→新） */
const caches = new Map<string, IdeToolDefCache>();

/**
 * 组装缓存键（线程 + 指纹，制表符分隔避免拼接歧义）。
 * @param threadId 线程 id
 * @param fingerprint 定义输入指纹
 * @returns 缓存键
 */
function cacheKey(threadId: string, fingerprint: string): string {
  return `${threadId}\u0001${fingerprint}`;
}

/**
 * 构建单条目定义缓存（Map 闭包；经 getThreadIdeToolDefCache 获取实例）。
 * @returns 定义缓存实例
 */
function createIdeToolDefCache(): IdeToolDefCache {
  const defs = new Map<string, unknown>();
  // info 表面冻结快照槽：同表面跨轮复用，表面重建（新缓存实例）时重新取快照
  let surfaceSnapshot: { value: unknown } | undefined;
  return {
    get<R>(name: string, build: () => R): R {
      const hit = defs.get(name);
      if (hit !== undefined) {
        return hit as R;
      }
      const built = build();
      defs.set(name, built);
      return built;
    },
    getSurfaceSnapshot<T>(build: () => T): T {
      if (surfaceSnapshot === undefined) {
        surfaceSnapshot = { value: build() };
      }
      return surfaceSnapshot.value as T;
    },
  };
}

/**
 * 获取线程×指纹对应的定义缓存（同键复用同一实例，不同键隔离）。
 * 命中时刷新 LRU 次序；超出容量上限时淘汰最旧条目（下次访问重建）。
 * @param threadId 线程 id
 * @param fingerprint 定义输入指纹
 * @returns 该键对应的定义缓存
 */
export function getThreadIdeToolDefCache(threadId: string, fingerprint: string): IdeToolDefCache {
  const key = cacheKey(threadId, fingerprint);
  const existing = caches.get(key);
  if (existing) {
    // info 命中即刷新 LRU 次序（删除后重插到队尾）
    caches.delete(key);
    caches.set(key, existing);
    return existing;
  }
  const created = createIdeToolDefCache();
  caches.set(key, created);
  if (caches.size > IDE_TOOL_DEF_CACHE_MAX_ENTRIES) {
    const oldest = caches.keys().next().value;
    if (oldest !== undefined) {
      caches.delete(oldest);
    }
  }
  return created;
}

/** 清空全部定义缓存（设置/覆盖变更联动；下一轮按新指纹重建） */
export function clearIdeToolDefCaches(): void {
  caches.clear();
}
