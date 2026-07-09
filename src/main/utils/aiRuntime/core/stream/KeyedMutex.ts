// info KeyedMutex — 键控互斥锁
// info 按 key（conversationId）串行化并发操作，防止消息乱序
// info 空闲时自动丢弃锁，无需手动 release

// info 锁条目
interface LockEntry {
  // info 执行完成后的 resolve
  resolve: () => void;
  // info 锁状态
  released: boolean;
}

// info 键控互斥锁类
export class KeyedMutex {
  // info key → lock 映射
  private locks: Map<string, LockEntry> = new Map();

  // info 带锁执行 — 同一 key 串行，不同 key 并行
  // info 空闲时（无等待者）自动丢弃锁
  async runExclusive<T>(key: string, fn: () => Promise<T>): Promise<T> {
    // info 等待前一个锁释放
    const prevLock = this.locks.get(key);
    if (prevLock && !prevLock.released) {
      // info 链式等待前一个锁
      await new Promise<void>((resolve) => {
        const originalResolve = prevLock.resolve;
        prevLock.resolve = () => {
          originalResolve();
          resolve();
        };
      });
    }

    // info 创建新锁
    const entry: LockEntry = {
      resolve: () => {},
      released: false,
    };
    this.locks.set(key, entry);

    try {
      // info 执行受保护的函数
      return await fn();
    } finally {
      // info 释放锁
      entry.released = true;
      entry.resolve();

      // info 检查是否有等待者 — 无等待者时丢弃锁（防止内存泄漏）
      // info 当前实现：释放后立即丢弃，等待者由链式 Promise 处理
      if (this.locks.get(key) === entry) {
        this.locks.delete(key);
      }
    }
  }

  // info 检查指定 key 是否有活跃锁
  isLocked(key: string): boolean {
    const lock = this.locks.get(key);
    return lock !== undefined && !lock.released;
  }

  // info 获取所有活跃锁的 key 列表
  get lockedKeys(): string[] {
    const keys: string[] = [];
    for (const [key, lock] of this.locks) {
      if (!lock.released) {
        keys.push(key);
      }
    }
    return keys;
  }
}
