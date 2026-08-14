// info 异步队列 — 生产者 push，消费者 async 迭代
// info 用于 chat() 重构：ALS.run 内 push 事件，chat generator yield* 消费
// info 保证流式（实时 push/pull）+ tool.execute 时 ALS context 保持（async generator 的 yield 会破坏 ALS 边界，故用队列解耦生产/消费）

// info 异步队列（单消费者模型，适配 chat() 单 generator 消费场景）
export class AsyncQueue<T> {
  // info 缓冲区（无消费者时暂存）
  private buffer: T[] = [];
  // info 等待中的消费者 resolver
  private waiters: Array<(result: IteratorResult<T>) => void> = [];
  // info 是否已关闭
  private closed = false;

  // info 生产者：push 一个元素（若有等待消费者则直接交付，否则入缓冲）
  push(item: T): void {
    if (this.closed) return;
    const waiter = this.waiters.shift();
    if (waiter) {
      waiter({ value: item, done: false });
    } else {
      this.buffer.push(item);
    }
  }

  // info 关闭队列（唤醒所有等待消费者，标记结束）
  close(): void {
    if (this.closed) return;
    this.closed = true;
    // info 唤醒所有等待者（done:true，value 为 null 消费者不读取）
    while (this.waiters.length > 0) {
      this.waiters.shift()!({ value: null as unknown as T, done: true });
    }
  }

  // info 消费者：作为 AsyncIterable（yield* 消费）
  async *[Symbol.asyncIterator](): AsyncIterator<T> {
    while (true) {
      // info 缓冲有数据，直接 yield
      if (this.buffer.length > 0) {
        yield this.buffer.shift()!;
        continue;
      }
      // info 已关闭，结束迭代
      if (this.closed) return;
      // info 无数据未关闭，等待生产者 push 或 close
      const result = await new Promise<IteratorResult<T>>((resolve) => {
        this.waiters.push(resolve);
      });
      if (result.done) return;
      yield result.value;
    }
  }
}
