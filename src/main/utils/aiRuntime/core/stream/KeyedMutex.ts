// info KeyedMutex — 键控互斥锁
// info 按 key（conversationId）串行化并发操作，防止消息乱序
// info 使用 Promise 队列实现：多个等待者按顺序依次唤醒，链尾空闲时自动丢弃锁

// info 键控互斥锁类
export class KeyedMutex {
  // info key → 锁队列尾部 Promise（尾锁）
  // info 同一 key 的后续调用通过 await 尾锁实现串行化
  private tails: Map<string, Promise<void>> = new Map();

  // info 带锁执行 — 同一 key 串行，不同 key 并行
  // info 链尾任务完成且无新等待者时自动丢弃锁（防止内存泄漏）
  async runExclusive<T>(key: string, fn: () => Promise<T>): Promise<T> {
    // info 获取当前尾锁并立即追加新的尾锁（先入队，避免并发任务相互覆盖）
    const prevTail = this.tails.get(key) ?? Promise.resolve();
    let release!: () => void;
    const nextTail = new Promise<void>((resolve) => {
      release = resolve;
    });
    this.tails.set(key, nextTail);

    // info 等待前一个任务完成（多个等待者按顺序依次唤醒，互斥不失效）
    await prevTail;

    try {
      // info 执行受保护的函数
      return await fn();
    } finally {
      // info 释放尾锁，唤醒下一个等待者
      release();

      // info 仅当自己是链尾时清理锁（有新等待者时由最后一个任务清理）
      if (this.tails.get(key) === nextTail) {
        this.tails.delete(key);
      }
    }
  }

  // info 检查指定 key 是否有活跃锁（含排队中的任务）
  isLocked(key: string): boolean {
    return this.tails.has(key);
  }

  // info 获取所有活跃锁的 key 列表
  get lockedKeys(): string[] {
    return Array.from(this.tails.keys());
  }
}
