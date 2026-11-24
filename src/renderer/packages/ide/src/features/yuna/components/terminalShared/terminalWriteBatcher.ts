/**
 * 终端输出写入合批器：把同一帧内的多个输出块合并成一次写入，
 * 保持入队顺序与滚动缓冲完整；销毁时取消调度并丢弃挂起数据。
 */

/** 默认单帧最大挂起字符数：超出立即同步冲刷，避免隐藏面板高频输出无限堆积 */
export const DEFAULT_TERMINAL_WRITE_BATCH_LIMIT = 1024 * 1024;

/** 合批器依赖：真实写回函数与可注入的帧调度器 */
export interface TerminalWriteBatcherOptions {
  /** 合并后的输出写回终端 */
  write(data: string): void;
  /** 帧调度器（测试可注入以确定性触发冲刷） */
  schedule?(callback: () => void): number;
  /** 帧取消器，与 schedule 保持同一机制 */
  cancel?(handle: number): void;
  /** 单帧最大挂起字符数，达到即同步冲刷 */
  maxPendingChars?: number;
}

/** 合批器能力：入队 / 立即冲刷 / 销毁 / 挂起字符数 */
export interface TerminalWriteBatcher {
  enqueue(chunk: string): void;
  flush(): void;
  dispose(): void;
  pendingLength(): number;
}

/** 默认帧调度：优先 rAF，缺失时退化为宏任务 */
function scheduleFrame(callback: () => void): number {
  if (typeof requestAnimationFrame === 'function') {
    return requestAnimationFrame(callback);
  }
  return window.setTimeout(callback, 0);
}

/** 默认帧取消：与 scheduleFrame 使用同一机制 */
function cancelFrame(handle: number): void {
  if (typeof requestAnimationFrame === 'function') {
    cancelAnimationFrame(handle);
    return;
  }
  window.clearTimeout(handle);
}

/** 创建输出合批器：入队顺序即写入顺序，合并刷新保证缓冲连续 */
export function createTerminalWriteBatcher(options: TerminalWriteBatcherOptions): TerminalWriteBatcher {
  const { write, schedule = scheduleFrame, cancel = cancelFrame } = options;
  const maxPendingChars = options.maxPendingChars ?? DEFAULT_TERMINAL_WRITE_BATCH_LIMIT;
  // 挂起输出块：数组顺序即写入顺序，合并后一次写回
  let pending: string[] = [];
  // 挂起字符数：达到阈值立即冲刷，保证内存上限
  let pendingChars = 0;
  // 已调度的帧句柄（null 表示当前无待冲刷帧）
  let frameHandle: number | null = null;
  // 销毁标记：销毁后忽略入队与调度回调
  let disposed = false;

  // 取消待冲刷帧（无待冲刷帧时无操作）
  const cancelScheduled = (): void => {
    if (frameHandle === null) {
      return;
    }
    cancel(frameHandle);
    frameHandle = null;
  };

  // 立即写出全部挂起块（保持顺序），写出异常不阻断后续输出
  const flush = (): void => {
    cancelScheduled();
    if (disposed || pending.length === 0) {
      return;
    }
    const data = pending.join('');
    pending = [];
    pendingChars = 0;
    try {
      write(data);
    } catch {
      /* 终端销毁等写出异常忽略，保持输出管线可用 */
    }
  };

  // 入队输出块：合并同一帧内的多次输出，超阈值时同步冲刷
  const enqueue = (chunk: string): void => {
    if (disposed || chunk.length === 0) {
      return;
    }
    pending.push(chunk);
    pendingChars += chunk.length;
    if (pendingChars >= maxPendingChars) {
      flush();
      return;
    }
    if (frameHandle === null) {
      frameHandle = schedule(flush);
    }
  };

  // 销毁：取消调度、清空挂起数据并停止接收新输出
  const dispose = (): void => {
    if (disposed) {
      return;
    }
    disposed = true;
    cancelScheduled();
    pending = [];
    pendingChars = 0;
  };

  // 当前挂起字符数（容量观测与测试使用）
  const pendingLength = (): number => pendingChars;

  return { enqueue, flush, dispose, pendingLength };
}
