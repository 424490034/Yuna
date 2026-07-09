// info RAFBuffer — requestAnimationFrame 批处理，累积多帧 chunk 一次 flush
// info 避免每次 SSE chunk 都触发 React 渲染，大幅降低渲染帧率开销

// info RAFBuffer 泛型批处理缓冲器
export class RAFBuffer<T> {
  // info 缓冲队列
  private chunks: T[] = [];

  // info 是否已调度 rAF 回调
  private scheduled = false;

  // info flush 回调，每次 batch 出队时调用
  private onFlush: (chunks: T[]) => void;

  constructor(onFlush: (chunks: T[]) => void) {
    this.onFlush = onFlush;
  }

  // info 入队一个 chunk，如果未调度则通过 rAF 调度 flush
  enqueue(chunk: T): void {
    this.chunks.push(chunk);
    if (!this.scheduled) {
      this.scheduled = true;
      requestAnimationFrame(() => {
        // info 快照当前缓冲并清空
        const batch = this.chunks;
        this.chunks = [];
        this.scheduled = false;
        if (batch.length > 0) {
          this.onFlush(batch);
        }
      });
    }
  }

  // info 立即 flush 所有待处理的 chunk（用于组件卸载前清空）
  flush(): void {
    if (this.chunks.length > 0) {
      const batch = this.chunks;
      this.chunks = [];
      this.scheduled = false;
      this.onFlush(batch);
    }
  }

  // info 清空缓冲，丢弃所有未处理 chunk（用于停止/中止场景）
  clear(): void {
    this.chunks = [];
    this.scheduled = false;
  }
}
