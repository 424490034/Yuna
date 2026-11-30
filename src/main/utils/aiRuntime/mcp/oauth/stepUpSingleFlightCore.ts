/**
 * step-up 重授权单飞协调器。
 *
 * 同一 server 的并发 403 只触发一次浏览器授权，其余调用共享同一结果；
 * 任务结束后立即释放键，下一次 403 可再次触发（每次工具调用至多一次 step-up）。
 */
export class StepUpSingleFlight {
  // info 进行中的授权任务
  private readonly inflight = new Map<string, Promise<boolean>>();

  /**
   * 以 key 单飞执行任务。
   * @param key 单飞键（通常为 serverId）
   * @param task 实际授权任务
   */
  run(key: string, task: () => Promise<boolean>): Promise<boolean> {
    const existing = this.inflight.get(key);
    if (existing) {
      return existing;
    }
    const pending = task().finally(() => {
      this.inflight.delete(key);
    });
    this.inflight.set(key, pending);
    return pending;
  }

  /** 是否存在进行中的授权 */
  has(key: string): boolean {
    return this.inflight.has(key);
  }

  /** 清空（测试/进程收尾用） */
  clear(): void {
    this.inflight.clear();
  }
}
