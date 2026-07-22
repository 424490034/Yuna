// info 基于 async-mutex 的键控互斥锁管理器（每知识库粒度）
// info 支持超时机制，通过 async-mutex 的 withTimeout 包装实现
import { Mutex, withTimeout } from 'async-mutex';

// 默认超时时间（30 秒）
const DEFAULT_TIMEOUT = 30_000;

export class KnowledgeLockManager {
  private static instance: KnowledgeLockManager;

  // 锁映射：baseId -> Mutex 实例（原始互斥锁，不带超时包装）
  private mutexes = new Map<string | number, Mutex>();

  // 私有构造函数，强制使用单例模式
  private constructor() {}

  // 获取单例实例
  static getInstance(): KnowledgeLockManager {
    if (!KnowledgeLockManager.instance) {
      KnowledgeLockManager.instance = new KnowledgeLockManager();
    }
    return KnowledgeLockManager.instance;
  }

  // 带锁执行 — 同一 baseId 串行，不同 baseId 并行
  // 默认 30 秒超时，超时抛出 Error: timeout while waiting for mutex to become available
  // @param timeoutMs 可选自定义超时时间（毫秒），默认使用 DEFAULT_TIMEOUT
  async runExclusive<T>(
    baseId: string | number,
    fn: () => Promise<T>,
    timeoutMs: number = DEFAULT_TIMEOUT,
  ): Promise<T> {
    // 获取或创建对应 baseId 的原始 Mutex（不带超时）
    if (!this.mutexes.has(baseId)) {
      this.mutexes.set(baseId, new Mutex());
    }
    const mutex = this.mutexes.get(baseId)!;

    // 使用 withTimeout 临时包装，支持每调用自定义超时
    const timedMutex = withTimeout(mutex, timeoutMs);

    // 获取锁，超时自动释放
    const release = await timedMutex.acquire();
    try {
      return await fn();
    } finally {
      release();
    }
  }

  // 清空所有锁
  clear(): void {
    this.mutexes.clear();
  }

  // 获取当前持有锁的数量（正在被锁定的 baseId 数量）
  getLockCount(): number {
    let count = 0;
    for (const mutex of this.mutexes.values()) {
      if (mutex.isLocked()) {
        count++;
      }
    }
    return count;
  }
}