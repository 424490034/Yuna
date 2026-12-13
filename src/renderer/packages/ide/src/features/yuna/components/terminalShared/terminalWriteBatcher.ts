/**
 * 终端输出写入合批器：把同一帧内的多个输出块合并成一次写入，
 * 保持入队顺序与滚动缓冲完整；销毁时取消调度并丢弃挂起数据。
 *
 * 流控（1:1 对齐 VS Code）：
 * - 常量与语义来自 src/vs/platform/terminal/common/terminal.ts 的 FlowControlConstants
 *   （HighWatermarkChars=100000 / LowWatermarkChars=5000 / CharCountAckSize=5000），
 *   ack 行为对齐 src/vs/platform/terminal/node/terminalProcess.ts 的
 *   acknowledgeDataEvent / clearUnacknowledgedChars，以及
 *   src/vs/workbench/contrib/terminal/browser/terminalProcessManager.ts 的 AckDataBufferer。
 * - 未启用流控时行为与旧版完全一致（既有调用方零感知）。
 */

/** 默认单帧最大挂起字符数：超出立即同步冲刷，避免隐藏面板高频输出无限堆积 */
export const DEFAULT_TERMINAL_WRITE_BATCH_LIMIT = 1024 * 1024;

/**
 * 流控高水位（未确认字符数上限）：超过即暂停向 xterm 下发。
 * 1:1 取自 VS Code FlowControlConstants.HighWatermarkChars = 100000。
 */
export const TERMINAL_HIGH_WATERMARK_CHARS = 100000;

/**
 * 流控低水位：暂停后未确认字符数回落到该值以下才恢复下发。
 * 1:1 取自 VS Code FlowControlConstants.LowWatermarkChars = 5000。
 */
export const TERMINAL_LOW_WATERMARK_CHARS = 5000;

/**
 * ack 聚合粒度：客户端每解析满该字符数才向 pty 转发一次 ack。
 * 1:1 取自 VS Code FlowControlConstants.CharCountAckSize = 5000
 * （必须 <= 低水位，否则终端永远无法恢复）。
 */
export const TERMINAL_CHAR_COUNT_ACK_SIZE = 5000;

/** 合批器依赖：真实写回函数与可注入的帧调度器 */
export interface TerminalWriteBatcherOptions {
  /**
   * 合并后的输出写回终端。
   * 启用流控时第二个参数为"已写出并被 xterm 解析完成"的回调；
   * 写回函数必须在该时机调用它（xterm.write(data, callback) 原生支持），
   * 否则未确认计数只增不减，流控会在高水位后永久暂停。
   */
  write(data: string, callback?: () => void): void;
  /** 帧调度器（测试可注入以确定性触发冲刷） */
  schedule?(callback: () => void): number;
  /** 帧取消器，与 schedule 保持同一机制 */
  cancel?(handle: number): void;
  /** 单帧最大挂起字符数，达到即同步冲刷 */
  maxPendingChars?: number;
  /** 是否启用 VS Code 同款流控（默认关闭，保持既有调用方行为不变） */
  flowControl?: boolean;
  /** 流控高水位，缺省对齐 VS Code HighWatermarkChars */
  highWatermarkChars?: number;
  /** 流控低水位，缺省对齐 VS Code LowWatermarkChars */
  lowWatermarkChars?: number;
  /** ack 聚合粒度，缺省对齐 VS Code CharCountAckSize */
  charCountAckSize?: number;
  /** 数据被解析完成后向 pty 侧转发 ack 的回调（按 CharCountAckSize 粒度，对齐 AckDataBufferer） */
  onAck?(charCount: number): void;
}

/** 合批器能力：入队 / 立即冲刷 / 销毁 / 挂起字符数 / 流控 */
export interface TerminalWriteBatcher {
  enqueue(chunk: string): void;
  flush(): void;
  dispose(): void;
  pendingLength(): number;
  /** 上报已被 pty 侧确认消费的字符数（对齐 ITerminalChildProcess.acknowledgeDataEvent） */
  acknowledgeDataEvent(charCount: number): void;
  /** 清零未确认计数并强制恢复下发（对齐 ITerminalChildProcess.clearUnacknowledgedChars） */
  clearUnacknowledgedChars(): void;
  /** 手动恢复下发（"渲染空闲恢复"钩子；仅流控启用时有意义） */
  resume(): void;
  /** 当前是否处于流控暂停状态（观测用） */
  isPaused(): boolean;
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
  // 流控参数：缺省值 1:1 取自 VS Code FlowControlConstants
  const flowControl = options.flowControl ?? false;
  const highWatermarkChars = Math.max(1, options.highWatermarkChars ?? TERMINAL_HIGH_WATERMARK_CHARS);
  const lowWatermarkChars = Math.max(0, options.lowWatermarkChars ?? TERMINAL_LOW_WATERMARK_CHARS);
  const charCountAckSize = Math.max(1, options.charCountAckSize ?? TERMINAL_CHAR_COUNT_ACK_SIZE);
  const onAck = options.onAck;
  // 挂起输出块：数组顺序即写入顺序，合并后一次写回
  let pending: string[] = [];
  // 挂起字符数：达到阈值立即冲刷，保证内存上限
  let pendingChars = 0;
  // 已调度的帧句柄（null 表示当前无待冲刷帧）
  let frameHandle: number | null = null;
  // 销毁标记：销毁后忽略入队与调度回调
  let disposed = false;
  // 未确认字符数：数据离开 pty（入队）时增加，xterm 解析完成或外部 ack 时减少
  // （对齐 terminalProcess._unacknowledgedCharCount）
  let unackedChars = 0;
  // 流控暂停标记：超过高水位置位，回落到低水位以下复位（对齐 terminalProcess._isPtyPaused）
  let paused = false;
  // ack 聚合缓冲：未转发给 pty 的已确认字符数（对齐 AckDataBufferer._unsentCharCount）
  let unsentAckChars = 0;

  // 取消待冲刷帧（无待冲刷帧时无操作）
  const cancelScheduled = (): void => {
    if (frameHandle === null) {
      return;
    }
    cancel(frameHandle);
    frameHandle = null;
  };

  // 按 CharCountAckSize 粒度聚合并转发 ack（1:1 对齐 AckDataBufferer.ack 的 while 循环）
  const forwardAck = (charCount: number): void => {
    unsentAckChars += charCount;
    if (!onAck) {
      return;
    }
    while (unsentAckChars > charCountAckSize) {
      unsentAckChars -= charCountAckSize;
      try {
        onAck(charCountAckSize);
      } catch {
        /* ack 转发异常不阻断输出管线 */
      }
    }
  };

  // 恢复下发：复位暂停标记并补排一帧，把暂停期间缓冲的数据冲刷出去
  const tryResume = (): void => {
    if (!paused) {
      return;
    }
    paused = false;
    if (pending.length > 0) {
      scheduleFlush();
    }
  };

  // 数据被 xterm 解析完成：回冲未确认计数、转发 ack，并在低于低水位时恢复
  // （对齐 terminalProcess.acknowledgeDataEvent 的 Resume 分支）
  const onDataParsed = (charCount: number): void => {
    unackedChars = Math.max(unackedChars - charCount, 0);
    forwardAck(charCount);
    if (paused && unackedChars < lowWatermarkChars) {
      tryResume();
    }
  };

  // 强制写出全部挂起块（保持顺序），写出异常不阻断后续输出
  const flushNow = (): void => {
    cancelScheduled();
    if (disposed || pending.length === 0) {
      return;
    }
    const data = pending.join('');
    pending = [];
    pendingChars = 0;
    try {
      if (flowControl) {
        // 启用流控时携带解析完成回调，驱动 ack 与低水位恢复
        write(data, () => {
          if (!disposed) {
            onDataParsed(data.length);
          }
        });
      } else {
        write(data);
      }
    } catch {
      /* 终端销毁等写出异常忽略，保持输出管线可用 */
    }
  };

  // 帧回调：流控暂停期间不下发，缓冲数据等待恢复后再冲刷
  const frameFlush = (): void => {
    frameHandle = null;
    if (paused) {
      return;
    }
    flushNow();
  };

  // 调度下一帧冲刷（已有待冲刷帧时无操作）
  const scheduleFlush = (): void => {
    if (frameHandle === null && !disposed) {
      frameHandle = schedule(frameFlush);
    }
  };

  // 入队输出块：合并同一帧内的多次输出，超阈值时同步冲刷
  const enqueue = (chunk: string): void => {
    if (disposed || chunk.length === 0) {
      return;
    }
    if (flowControl) {
      // 未确认计数在数据离开 pty 时累加（对齐 terminalProcess.onData 的 Handle flow control）
      unackedChars += chunk.length;
      if (!paused && unackedChars > highWatermarkChars) {
        // 超过高水位：暂停向 xterm 下发；上游 pty 推送照收照缓，
        // 由 onAck / acknowledgeDataEvent 在回落到低水位以下时恢复
        paused = true;
      }
    }
    pending.push(chunk);
    pendingChars += chunk.length;
    // 暂停期间仅缓冲，不调度冲刷（与 VS Code pty.pause() 期间客户端只收不写的语义一致）
    if (paused) {
      return;
    }
    if (pendingChars >= maxPendingChars) {
      flushNow();
      return;
    }
    scheduleFlush();
  };

  // 手动冲刷：绕过流控强制写出全部挂起数据（对齐 VS Code 退出时 _flushXtermData 语义）
  const flush = (): void => {
    flushNow();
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
    unackedChars = 0;
    unsentAckChars = 0;
  };

  // 外部 ack：未确认计数回冲，回落到低水位以下时恢复下发
  const acknowledgeDataEvent = (charCount: number): void => {
    if (!flowControl || charCount <= 0) {
      return;
    }
    // Prevent lower than 0 to heal from errors（与 VS Code 源注释一致）
    unackedChars = Math.max(unackedChars - charCount, 0);
    if (paused && unackedChars < lowWatermarkChars) {
      tryResume();
    }
  };

  // 清零未确认计数并强制恢复（对齐 terminalProcess.clearUnacknowledgedChars 的 force resume）
  const clearUnacknowledgedChars = (): void => {
    if (!flowControl) {
      return;
    }
    unackedChars = 0;
    unsentAckChars = 0;
    tryResume();
  };

  // 手动恢复：渲染空闲时的强制恢复钩子
  const resume = (): void => {
    if (!flowControl) {
      return;
    }
    tryResume();
  };

  // 当前挂起字符数（容量观测与测试使用）
  const pendingLength = (): number => pendingChars;

  // 当前是否处于流控暂停（观测用）
  const isPaused = (): boolean => paused;

  return { enqueue, flush, dispose, pendingLength, acknowledgeDataEvent, clearUnacknowledgedChars, resume, isPaused };
}
