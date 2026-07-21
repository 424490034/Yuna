// info 基于队列的互斥锁管理器（每知识库粒度）
// info 每个等待者获得独立的 resolve 回调，确保一次只唤醒一个等待者
export class KnowledgeLockManager {
  // info 锁队列：baseId -> { resolve, reject }[]
  private lockQueues = new Map<number, Array<{ resolve: () => void; reject: (err: Error) => void }>>();
  // info 当前持有锁的 baseId 集合
  private heldLocks = new Set<number>();
  // info 已释放锁的历史计数（用于辅助诊断）
  private releasedCount = 0;

  acquire(baseId: number): Promise<void> {
    return new Promise<void>((resolve, reject) => {
      if (!this.heldLocks.has(baseId)) {
        // info 没有竞争者，直接获取锁
        this.heldLocks.add(baseId);
        resolve();
      } else {
        // info 有竞争者，入队等待
        if (!this.lockQueues.has(baseId)) {
          this.lockQueues.set(baseId, []);
        }
        this.lockQueues.get(baseId)!.push({ resolve, reject });
      }
    });
  }

  tryAcquire(baseId: number): boolean {
    if (!this.heldLocks.has(baseId)) {
      this.heldLocks.add(baseId);
      return true;
    }
    return false;
  }

  release(baseId: number): void {
    if (!this.heldLocks.has(baseId)) {
      return; // info 未持有锁，忽略释放
    }

    const queue = this.lockQueues.get(baseId);
    if (queue && queue.length > 0) {
      // info 唤醒下一个等待者
      const next = queue.shift()!;
      // info 注意：不修改 heldLocks，因为锁控制权转移给下一个
      next.resolve();
      if (queue.length === 0) {
        this.lockQueues.delete(baseId);
      }
    } else {
      // info 没有等待者，直接释放
      this.heldLocks.delete(baseId);
    }
    this.releasedCount++;
  }

  isLocked(baseId: number): boolean {
    return this.heldLocks.has(baseId);
  }

  get lockCount_total(): number {
    return this.releasedCount;
  }
}

export const knowledgeLockManager = new KnowledgeLockManager();