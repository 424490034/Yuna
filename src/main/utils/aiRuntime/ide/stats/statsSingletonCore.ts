/**
 * statsSingletonCore — 统计服务惰性异步单例（并发安全）
 *
 * 口径：
 * - 首次 get 触发 factory，并发调用共享同一个 in-flight promise；
 * - factory 失败时清空缓存，下一次 get 可重试；
 * - reset 用于测试或显式重建。
 */

/** 惰性异步单例 */
export interface AsyncSingleton<T> {
  /** 获取单例（并发安全） */
  get(): Promise<T>;
  /** 清空已缓存的结果，下一次 get 重新初始化 */
  reset(): void;
}

/**
 * 创建惰性异步单例
 *
 * @param factory 初始化工厂（仅在首次或重置后调用）
 * @returns 单例访问器
 */
export function createAsyncSingleton<T>(factory: () => Promise<T>): AsyncSingleton<T> {
  // info 失败时清空缓存，避免错误结果被永久缓存
  let pending: Promise<T> | null = null;
  return {
    get(): Promise<T> {
      if (!pending) {
        pending = factory().catch((error: unknown) => {
          pending = null;
          throw error;
        });
      }
      return pending;
    },
    reset(): void {
      pending = null;
    },
  };
}
