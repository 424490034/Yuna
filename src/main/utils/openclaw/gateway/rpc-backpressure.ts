type GatewayRpcRunner = (method: string, params?: unknown, timeoutMs?: number) => Promise<unknown>;

type QueuedRpc = {
  run: () => Promise<void>;
};

/** 对对象/数组进行稳定序列化，保证键有序 */
function stableStringify(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value);
  }

  if (Array.isArray(value)) {
    return `[${value.map((item) => stableStringify(item)).join(',')}]`;
  }

  const record = value as Record<string, unknown>;
  return `{${Object.keys(record).sort().map((key) => (
    `${JSON.stringify(key)}:${stableStringify(record[key])}`
  )).join(',')}}`;
}

export interface GatewayRpcBackpressureOptions {
  maxConcurrentHistory?: number;
}

/**
 * 防止渲染进程扇出向 OpenClaw 转发无限制的昂贵 chat.history RPC 调用
 * Gateway 仍持有权威响应；此类仅合并重复的进行中 history 调用，
 * 并将不同的 history 请求通过小型 FIFO 队列运行
 */
export class GatewayRpcBackpressure {
  private readonly maxConcurrentHistory: number;
  private readonly inFlightHistory = new Map<string, Promise<unknown>>();
  private readonly queue: QueuedRpc[] = [];
  private activeHistory = 0;

  constructor(options: GatewayRpcBackpressureOptions = {}) {
    this.maxConcurrentHistory = Math.max(1, options.maxConcurrentHistory ?? 2);
  }

  /** 执行 RPC 调用，对 chat.history 进行合并和排队 */
  run(
    method: string,
    params: unknown,
    timeoutMs: number | undefined,
    runner: GatewayRpcRunner,
  ): Promise<unknown> {
    if (method !== 'chat.history') {
      return runner(method, params, timeoutMs);
    }

    const key = `${method}:${stableStringify(params)}:${timeoutMs ?? 'default'}`;
    const existing = this.inFlightHistory.get(key);
    if (existing) return existing;

    const promise = this.enqueueHistory(() => runner(method, params, timeoutMs))
      .finally(() => {
        if (this.inFlightHistory.get(key) === promise) {
          this.inFlightHistory.delete(key);
        }
      });
    this.inFlightHistory.set(key, promise);
    return promise;
  }

  /** 获取诊断信息 */
  getDiagnostics(): { activeHistory: number; queuedHistory: number; inFlightHistory: number } {
    return {
      activeHistory: this.activeHistory,
      queuedHistory: this.queue.length,
      inFlightHistory: this.inFlightHistory.size,
    };
  }

  /** 将 history 任务加入 FIFO 队列 */
  private enqueueHistory(work: () => Promise<unknown>): Promise<unknown> {
    return new Promise((resolve, reject) => {
      const queued: QueuedRpc = {
        run: async () => {
          this.activeHistory += 1;
          try {
            resolve(await work());
          } catch (error) {
            reject(error);
          } finally {
            this.activeHistory -= 1;
            this.drain();
          }
        },
      };
      this.queue.push(queued);
      this.drain();
    });
  }

  /** 从队列中取出并执行下一个任务 */
  private drain(): void {
    while (this.activeHistory < this.maxConcurrentHistory) {
      const next = this.queue.shift();
      if (!next) return;
      void next.run();
    }
  }
}
