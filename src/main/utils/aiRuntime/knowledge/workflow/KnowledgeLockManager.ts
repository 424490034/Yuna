// info 知识库锁管理器
// info 基于 Mutex 的每库互斥锁，保护关键写入路径
// info 使用完毕后自动清理空闲的 Mutex

interface Mutex {
  promise: Promise<void>;
  resolve: () => void;
  // info 等待者数量
  waiters: number;
  // info 最后使用时间
  lastUsedAt: number;
}

// info 锁空闲超时（毫秒），超过此时间未使用的锁将被清理
const LOCK_IDLE_TIMEOUT_MS = 5 * 60 * 1000;

// info 锁获取超时（毫秒）
const LOCK_ACQUISITION_TIMEOUT_MS = 30 * 1000;

export class KnowledgeLockManager {
  private readonly mutexes = new Map<string, Mutex>();
  private cleanupTimer: ReturnType<typeof setInterval> | null = null;

  constructor() {
    // info 定期清理空闲锁
    this.cleanupTimer = setInterval(() => this.cleanupIdleLocks(), LOCK_IDLE_TIMEOUT_MS);
    // info 允许进程在定时器唯一引用时退出
    if (this.cleanupTimer && typeof this.cleanupTimer === 'object' && 'unref' in this.cleanupTimer) {
      (this.cleanupTimer as NodeJS.Timeout).unref();
    }
  }

  // info 在锁内执行异步任务
  async withBaseMutationLock<T>(baseId: string, task: () => Promise<T>): Promise<T> {
    const release = await this.acquire(baseId);
    try {
      return await task();
    } finally {
      release();
    }
  }

  // info 获取锁
  private acquire(baseId: string): Promise<() => void> {
    return new Promise<() => void>((resolve, reject) => {
      const timeout = setTimeout(() => {
        reject(new Error(`Lock acquisition timeout for base: ${baseId}`));
      }, LOCK_ACQUISITION_TIMEOUT_MS);

      const tryAcquire = () => {
        const existing = this.mutexes.get(baseId);
        if (!existing) {
          // info 创建新锁
          let resolveMutex!: () => void;
          const promise = new Promise<void>((r) => {
            resolveMutex = r;
          });
          this.mutexes.set(baseId, {
            promise,
            resolve: resolveMutex,
            waiters: 0,
            lastUsedAt: Date.now(),
          });
          clearTimeout(timeout);
          resolve(() => this.release(baseId));
          return;
        }

        // info 有锁在占用，排队等待
        existing.waiters++;
        const prevPromise = existing.promise;

        prevPromise.then(() => {
          existing.waiters--;
          // info 创建新的 Promise 供下一个等待者使用
          let nextResolve!: () => void;
          const nextPromise = new Promise<void>((r) => {
            nextResolve = r;
          });
          existing.promise = nextPromise;
          existing.resolve = nextResolve;
          existing.lastUsedAt = Date.now();
          clearTimeout(timeout);
          resolve(() => this.release(baseId));
        });
      };

      // info 使用微任务队列防止同步死锁
      queueMicrotask(tryAcquire);
    });
  }

  // info 释放锁
  private release(baseId: string): void {
    const mutex = this.mutexes.get(baseId);
    if (mutex) {
      mutex.lastUsedAt = Date.now();
      mutex.resolve();
    }
  }

  // info 清理空闲锁
  private cleanupIdleLocks(): void {
    const now = Date.now();
    for (const [baseId, mutex] of this.mutexes.entries()) {
      if (mutex.waiters === 0 && (now - mutex.lastUsedAt) > LOCK_IDLE_TIMEOUT_MS) {
        this.mutexes.delete(baseId);
      }
    }
  }

  // info 销毁锁管理器
  destroy(): void {
    if (this.cleanupTimer) {
      clearInterval(this.cleanupTimer);
      this.cleanupTimer = null;
    }
    this.mutexes.clear();
  }

  // info 获取当前活跃锁数量
  get activeLockCount(): number {
    return this.mutexes.size;
  }
}