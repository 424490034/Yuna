/**
 * threadScopedRegistryCore — 线程级容量受限注册表核心。
 *
 * 进程级缓存以线程 id 为键（压缩残余 token、固定上下文死路告警去重等），
 * 写入触发 FIFO 淘汰且线程删除时显式回收，避免注册表随会话数无界增长。
 */

/** 线程级注册表接口 */
export interface ThreadScopedRegistry<T> {
  /** 写入线程条目（重复写入刷新淘汰位置） */
  set(threadId: string, value: T): void;
  /** 读取线程条目（无记录返回 undefined） */
  get(threadId: string): T | undefined;
  /** 判定线程条目是否存在 */
  has(threadId: string): boolean;
  /** 删除线程条目（线程删除或一次性消费时调用） */
  delete(threadId: string): void;
  /** 清空全部条目（设置变更/缓存整体失效时调用） */
  clear(): void;
  /** 当前条目数（只读） */
  readonly size: number;
}

/**
 * 创建线程级容量受限注册表：
 * 容量非法（非有限或非正）时回退为 1，保证注册表始终有界。
 * @param maxEntries 容量上限
 * @returns 注册表实例
 */
export function createThreadScopedRegistry<T>(maxEntries: number): ThreadScopedRegistry<T> {
  // info 容量兜底：非法值至少保留 1 条，杜绝无界增长
  const capacity =
    Number.isFinite(maxEntries) && maxEntries > 0 ? Math.floor(maxEntries) : 1;
  const entries = new Map<string, T>();
  return {
    set(threadId: string, value: T): void {
      // info 先删后写：重复写入刷新位置，FIFO 淘汰顺序与最近写入一致
      entries.delete(threadId);
      entries.set(threadId, value);
      while (entries.size > capacity) {
        const oldest = entries.keys().next();
        if (oldest.done) {
          break;
        }
        entries.delete(oldest.value);
      }
    },
    get(threadId: string): T | undefined {
      return entries.get(threadId);
    },
    has(threadId: string): boolean {
      return entries.has(threadId);
    },
    delete(threadId: string): void {
      entries.delete(threadId);
    },
    clear(): void {
      entries.clear();
    },
    get size(): number {
      return entries.size;
    },
  };
}
