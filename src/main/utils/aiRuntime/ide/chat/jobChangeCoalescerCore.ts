/**
 * jobChangeCoalescerCore — 任务状态变更按窗口合帧（纯逻辑 + 注入定时器）。
 *
 * 同一窗口内多次状态迁移只推送一次 jobs_changed，避免事件风暴；
 * 定时器由调用方注入，便于测试与统一清理。
 */

/** 定时器句柄（仅需取消能力） */
export interface CoalescerTimer {
  /** 取消定时器 */
  clear: () => void;
}

/** 合帧依赖注入 */
export interface JobChangeCoalescerOptions {
  /** 合帧窗口（毫秒） */
  windowMs?: number;
  /** 安排一次延迟执行（返回可取消句柄） */
  schedule: (run: () => void, delayMs: number) => CoalescerTimer;
  /** 窗口到期推送（winId + 首个线程 id） */
  flush: (winId: string, threadId: string) => void;
}

/** 单个窗口待推送状态 */
interface PendingWindow {
  /** 首个线程 id（渲染层只据此触发整体刷新） */
  threadId: string;
  /** 窗口定时器 */
  timer: CoalescerTimer;
}

/** 默认合帧窗口（毫秒） */
export const JOB_CHANGE_COALESCE_MS = 500;

/** 任务状态变更合帧器 */
export class JobChangeCoalescer {
  /** 窗口配置 */
  private readonly windowMs: number;

  /** 各窗口待推送状态 */
  private readonly pending = new Map<string, PendingWindow>();

  /** 注入依赖 */
  private readonly opts: JobChangeCoalescerOptions;

  /** 是否已释放（释放后忽略新事件，防退出期间再起定时器） */
  private disposed = false;

  constructor(options: JobChangeCoalescerOptions) {
    this.opts = options;
    this.windowMs = Math.max(0, Math.floor(options.windowMs ?? JOB_CHANGE_COALESCE_MS));
  }

  /**
   * 记录一次状态迁移；窗口内重复调用只保留首个线程并复用定时器。
   * @param winId 窗口 id
   * @param threadId 线程 id
   */
  push(winId: string, threadId: string): void {
    if (this.disposed || !winId) {
      return;
    }
    if (this.pending.has(winId)) {
      return;
    }
    const timer = this.opts.schedule(() => {
      const entry = this.pending.get(winId);
      if (!entry) {
        return;
      }
      this.pending.delete(winId);
      this.opts.flush(winId, entry.threadId);
    }, this.windowMs);
    this.pending.set(winId, { threadId, timer });
  }

  /** 清空全部待推送窗口（定时器必须取消） */
  dispose(): void {
    this.disposed = true;
    for (const entry of this.pending.values()) {
      entry.timer.clear();
    }
    this.pending.clear();
  }
}
