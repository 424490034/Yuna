/**
 * 线程级后台任务管理器精简版（AsyncJobManager 核心语义，剥离 pi 依赖）：
 * job 注册/结算/取消、投递重试退避、retention 与 consumed 双档回收。
 * 纯依赖注入设计（定时/投递 sink 均外部提供），可直接单测。
 */

/** 后台任务类型（当前仅 bash 命令；预留扩展位） */
export type IdeAsyncJobType = 'bash';

/** 后台任务行（投递与查询的单一数据载体） */
export interface IdeAsyncJob {
  id: string;
  /** 归属线程（投递路由与批量取消的键） */
  threadId: string;
  type: IdeAsyncJobType;
  status: 'running' | 'completed' | 'failed' | 'cancelled';
  startTime: number;
  /** 任务标签（命令摘要，渲染层卡片与 notice 文案共用） */
  label: string;
  abortController: AbortController;
  /** 完成结果文本（工作体 resolve 值） */
  resultText?: string;
  /** 失败原因文本（工作体 reject 或中止原因） */
  errorText?: string;
  /** 结果是否已投递（consumed 回收判据） */
  delivered: boolean;
  /** 派发该命令的对话轮所用模型 id（投递轮透传，防回落默认模型） */
  modelId?: string;
}

/** 任务工作体：接收任务自己的中止信号，resolve 为最终结果文本 */
export type IdeAsyncJobRunner = (signal: AbortSignal) => Promise<string>;

/** 投递 sink 载荷：自包含快照（job 行可能已被 retention 回收，投递仍须可完成） */
export interface IdeAsyncJobDeliveryInfo {
  jobId: string;
  threadId: string;
  type: IdeAsyncJobType;
  status: 'completed' | 'failed';
  startTime: number;
  label: string;
  /** 派发该命令的对话轮模型 id（投递轮透传） */
  modelId?: string;
}

/** 投递 sink：线程空闲时被调用；抛错表示本轮投递失败（触发退避重试） */
export type IdeAsyncJobDeliverySink = (
  info: IdeAsyncJobDeliveryInfo,
  text: string,
) => Promise<void>;

export interface IdeAsyncJobManagerOptions {
  /** 同时运行任务上限；已达上限时 register 返回 null（调用方回退前台直跑） */
  maxRunningJobs?: number;
  /** 未投递结算行的保留窗口（超时回收，防泄漏） */
  retentionMs?: number;
  /** 已投递行的宽限回收窗口（覆盖模型回读 agent 句柄的往返时间） */
  consumedEvictionMs?: number;
  /** 投递重试基础退避（毫秒） */
  retryBaseMs?: number;
  /** 投递重试最大退避（毫秒） */
  retryMaxMs?: number;
  /** 投递 sink（线程空闲后落库 aside + 自动开轮次） */
  onDeliver: IdeAsyncJobDeliverySink;
  /** 结算即时通知（completed/failed/cancelled 均触发；渲染层 live 刷新数据源，可选） */
  onSettle?: (info: IdeAsyncJobDeliveryInfo) => void;
}

/** 待投递条目（自包含快照 + 重试退避状态机；job 行回收不影响投递完成） */
interface PendingDelivery {
  info: IdeAsyncJobDeliveryInfo;
  text: string;
  attempt: number;
}

/** 单条投递最大尝试次数（超限死信丢弃；兜底防线程被删后无限重试泄漏） */
const MAX_DELIVERY_ATTEMPTS = 100;

/** 投递重试基础退避（毫秒） */
const RETRY_BASE_MS = 500;
/** 投递重试最大退避（毫秒） */
const RETRY_MAX_MS = 30_000;
/** 默认同时运行任务上限 */
const MAX_RUNNING_JOBS = 15;
/** 未投递结算行默认保留窗口 */
const RETENTION_MS = 5 * 60 * 1000;
/** 已投递行默认宽限回收窗口 */
const CONSUMED_EVICTION_MS = 30_000;

export class IdeAsyncJobManagerCore {
  private readonly jobs = new Map<string, IdeAsyncJob>();
  private readonly pendingDeliveries: PendingDelivery[] = [];
  private readonly evictionTimers = new Map<string, ReturnType<typeof setTimeout>>();
  private readonly opts: Required<Omit<IdeAsyncJobManagerOptions, 'retryBaseMs' | 'retryMaxMs' | 'maxRunningJobs' | 'retentionMs' | 'consumedEvictionMs' | 'onSettle'>> & {
    maxRunningJobs: number;
    retentionMs: number;
    consumedEvictionMs: number;
    retryBaseMs: number;
    retryMaxMs: number;
    onSettle?: (info: IdeAsyncJobDeliveryInfo) => void;
  };
  private counter = 0;
  private disposed = false;
  /** 投递推进中标志（防重入：多个 settle 相继触发时同一队头条目只投递一次） */
  private delivering = false;

  constructor(options: IdeAsyncJobManagerOptions) {
    this.opts = {
      onDeliver: options.onDeliver,
      onSettle: options.onSettle,
      maxRunningJobs: options.maxRunningJobs ?? MAX_RUNNING_JOBS,
      retentionMs: options.retentionMs ?? RETENTION_MS,
      consumedEvictionMs: options.consumedEvictionMs ?? CONSUMED_EVICTION_MS,
      retryBaseMs: options.retryBaseMs ?? RETRY_BASE_MS,
      retryMaxMs: options.retryMaxMs ?? RETRY_MAX_MS,
    };
  }

  /**
   * 注册后台任务并立即启动工作体；同时运行数达上限时返回 null（调用方回退前台直跑，
   * atCapacity 语义：不排队等待，避免用户感知为卡死）。
   */
  register(input: {
    threadId: string;
    type?: IdeAsyncJobType;
    label: string;
    /** 派发该命令的对话轮模型 id（投递轮透传） */
    modelId?: string;
    run: IdeAsyncJobRunner;
  }): IdeAsyncJob | null {
    if (this.disposed) {
      return null;
    }
    const runningCount = [...this.jobs.values()].filter(
      (j) => j.status === 'running',
    ).length;
    if (runningCount >= this.opts.maxRunningJobs) {
      return null;
    }
    this.counter += 1;
    const job: IdeAsyncJob = {
      id: `job_${Date.now().toString(36)}_${this.counter}`,
      threadId: input.threadId,
      type: input.type ?? 'bash',
      status: 'running',
      startTime: Date.now(),
      label: input.label,
      abortController: new AbortController(),
      delivered: false,
      ...(input.modelId ? { modelId: input.modelId } : {}),
    };
    this.jobs.set(job.id, job);
    // info 工作体独立成 Promise：转后台后仍继续运行；异常映射为 failed/cancelled 结算
    void input
      .run(job.abortController.signal)
      .then((text) => {
        job.status = 'completed';
        job.resultText = text;
      })
      .catch((err: unknown) => {
        if (job.abortController.signal.aborted) {
          job.status = 'cancelled';
          job.errorText = err instanceof Error ? err.message : String(err);
        } else {
          job.status = 'failed';
          job.errorText = err instanceof Error ? err.message : String(err);
        }
      })
      .finally(() => {
        this.settle(job);
      });
    return job;
  }

  /** 结算收口：cancelled 不投递（用户主动取消，模型经 job_status 查询获知），其余入投递队列 */
  private settle(job: IdeAsyncJob): void {
    // info 结算行统一按 retention 调度回收（未投递也不泄漏）；投递完成后改调 consumed 短窗口
    this.scheduleEviction(job.id, this.opts.retentionMs);
    // info 结算态归一：completed 之外的结算（failed/cancelled/running 兜底）统一按 failed 通知与投递
    const settledStatus: 'completed' | 'failed' =
      job.status === 'completed' ? 'completed' : 'failed';
    // info 结算即时通知（渲染层 live 状态刷新；cancelled 也触发）
    this.opts.onSettle?.({
      jobId: job.id,
      threadId: job.threadId,
      type: job.type,
      status: settledStatus,
      startTime: job.startTime,
      label: job.label,
    });
    if (job.status === 'cancelled') {
      return;
    }
    const text =
      job.status === 'completed' ? (job.resultText ?? '') : (job.errorText ?? '');
    this.pendingDeliveries.push({
      info: {
        jobId: job.id,
        threadId: job.threadId,
        type: job.type,
        status: settledStatus,
        startTime: job.startTime,
        label: job.label,
        ...(job.modelId ? { modelId: job.modelId } : {}),
      },
      text,
      attempt: 0,
    });
    this.processDeliveryQueue();
  }

  /** 投递队列推进：串行逐条尝试，失败退避重试（不阻塞后续条目入队） */
  private processDeliveryQueue(): void {
    // info 防重入：已有投递在途时直接返回（其完成回调会推进后续条目），
    // 避免 pending 期间新 settle 对同一队头重复触发 onDeliver 造成重复投递
    if (this.delivering) {
      return;
    }
    const entry = this.pendingDeliveries[0];
    if (!entry) {
      return;
    }
    this.delivering = true;
    // info 语义：job 行可能已被 retention 回收，投递仍以自包含快照完成
    this.opts
      .onDeliver(entry.info, entry.text)
      .then(() => {
        this.delivering = false;
        // info 按 jobId 定向移除队头（cancel 可能在在途期间 splice 队列，盲 shift 会错删）
        const idx = this.pendingDeliveries.findIndex(
          (d) => d.info.jobId === entry.info.jobId,
        );
        if (idx >= 0) {
          this.pendingDeliveries.splice(idx, 1);
        }
        const job = this.jobs.get(entry.info.jobId);
        if (job && job.delivered !== true) {
          job.delivered = true;
          // info 强制改调 consumed 短窗口（覆盖结算时的 retention 长窗口计时器）
          this.scheduleEviction(job.id, this.opts.consumedEvictionMs, true);
        }
        this.processDeliveryQueue();
      })
      .catch(() => {
        this.delivering = false;
        // info 指数退避 + 上限封顶（base 500ms / max 30s）：线程忙时等待空闲后重试
        entry.attempt += 1;
        if (entry.attempt >= MAX_DELIVERY_ATTEMPTS) {
          // info 死信：超限丢弃（线程长期不可达，行按 retention 自然回收）
          const idx = this.pendingDeliveries.indexOf(entry);
          if (idx >= 0) {
            this.pendingDeliveries.splice(idx, 1);
          }
          this.processDeliveryQueue();
          return;
        }
        const backoff = Math.min(
          this.opts.retryMaxMs,
          this.opts.retryBaseMs * 2 ** (entry.attempt - 1),
        );
        setTimeout(() => this.processDeliveryQueue(), backoff);
      });
  }

  /** 调度回收；force=true 时清掉既有计时器改按新窗口调度（consumed 覆盖 retention） */
  private scheduleEviction(jobId: string, delayMs: number, force = false): void {
    if (this.disposed) {
      return;
    }
    if (this.evictionTimers.has(jobId)) {
      if (!force) {
        return;
      }
      clearTimeout(this.evictionTimers.get(jobId));
      this.evictionTimers.delete(jobId);
    }
    const timer = setTimeout(() => {
      this.evictionTimers.delete(jobId);
      this.jobs.delete(jobId);
    }, delayMs);
    this.evictionTimers.set(jobId, timer);
  }

  /** 是否还有运行容量（false 时调用方回退前台直跑） */
  hasRunningCapacity(): boolean {
    let running = 0;
    for (const job of this.jobs.values()) {
      if (job.status === 'running') {
        running += 1;
      }
    }
    return running < this.opts.maxRunningJobs;
  }

  /**
   * 标记任务结果已被消费（模型经 job_status 显式读到完整结果）：
   * 挂起的自动投递一并移除，防模型二次收到相同输出后重跑已完成的命令
   */
  markDelivered(jobId: string): boolean {
    const job = this.jobs.get(jobId);
    // info 仅终态任务可标记消费（running 无完整结果可消费）
    if (!job || job.delivered || job.status === 'running') {
      return false;
    }
    job.delivered = true;
    const idx = this.pendingDeliveries.findIndex(
      (d) => d.info.jobId === jobId,
    );
    if (idx >= 0) {
      this.pendingDeliveries.splice(idx, 1);
    }
    this.scheduleEviction(jobId, this.opts.consumedEvictionMs, true);
    return true;
  }

  /** 取消任务：运行中则 abort（工作体负责终止子进程）；待投递条目一并移除 */
  cancel(jobId: string, reason = '任务已取消'): boolean {
    const job = this.jobs.get(jobId);
    if (!job || job.status !== 'running') {
      return false;
    }
    job.status = 'cancelled';
    job.errorText = reason;
    job.abortController.abort();
    const idx = this.pendingDeliveries.findIndex(
      (d) => d.info.jobId === jobId,
    );
    if (idx >= 0) {
      this.pendingDeliveries.splice(idx, 1);
    }
    return true;
  }

  /** 取消线程全部运行中任务（主对话中止/线程删除联动） */
  cancelAllForThread(threadId: string, reason?: string): number {
    let count = 0;
    for (const job of this.jobs.values()) {
      if (job.threadId === threadId && job.status === 'running') {
        this.cancel(job.id, reason);
        count += 1;
      }
    }
    return count;
  }

  /** 查询任务行（浅拷贝快照，防调用方篡改内部状态） */
  get(jobId: string): IdeAsyncJob | undefined {
    const job = this.jobs.get(jobId);
    return job ? { ...job } : undefined;
  }

  /** 列出任务行（可选按线程过滤；running 优先、新任务靠前） */
  list(threadId?: string): IdeAsyncJob[] {
    return [...this.jobs.values()]
      .filter((j) => !threadId || j.threadId === threadId)
      // info 新任务靠前；同毫秒注册时按 id 降序平局裁决（id 内嵌自增计数器，保稳定序）
      .sort(
        (a, b) => b.startTime - a.startTime || (a.id < b.id ? 1 : -1),
      )
      .map((j) => ({ ...j }));
  }

  /** 释放管理器：终止全部运行任务并清空计时器（应用退出/窗口销毁联动） */
  dispose(): void {
    this.disposed = true;
    for (const timer of this.evictionTimers.values()) {
      clearTimeout(timer);
    }
    this.evictionTimers.clear();
    for (const job of this.jobs.values()) {
      if (job.status === 'running') {
        job.status = 'cancelled';
        job.errorText = '会话已关闭';
        job.abortController.abort();
      }
    }
    this.jobs.clear();
    this.pendingDeliveries.length = 0;
  }
}
