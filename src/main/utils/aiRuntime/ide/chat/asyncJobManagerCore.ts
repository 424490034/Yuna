/**
 * 线程级后台任务管理器精简版（AsyncJobManager 核心语义，剥离 pi 依赖）：
 * job 注册/结算/取消、投递重试退避、retention 与 consumed 双档回收。
 * 纯依赖注入设计（定时/投递 sink 均外部提供），可直接单测。
 */

/** 后台任务类型（bash 命令 / eval 内核执行 / task 子代理任务；预留扩展位） */
export type IdeAsyncJobType = 'bash' | 'eval' | 'task';

/** 单条管道流的列举信息（proc://<id>/streams 行渲染） */
export interface IdeJobStreamInfo {
  /** 流序号（/streams/<n> 寻址键） */
  id: number;
  /** 是否仍开放（任务结算后关闭） */
  open: boolean;
  /** 累计字节数（含已丢弃头部） */
  total: number;
  /** 生产者描述（如命令 stdout） */
  producer: string;
  /** 消费者描述（如任务输出缓冲） */
  consumer: string;
}

/** 单条管道流的读取载荷（start>0 表示头部已丢弃的字节数） */
export interface IdeJobStreamChunk {
  /** 保留的字节 */
  data: Buffer;
  /** 头部已丢弃字节数（有界尾部保留的前缀丢弃量） */
  start: number;
}

/** 任务管道流保留面（proc://<id>/streams 读取；随任务行存续） */
export interface IdeJobPipeStreams {
  /** 列举全部流 */
  list(): IdeJobStreamInfo[];
  /** 读取某条流的保留字节；未命中返回 undefined */
  read(id: number): IdeJobStreamChunk | undefined;
  /** 结算时关闭全部流（进程退出后管道不再有字节） */
  closeAll(): void;
}

/**
 * 有界尾部管道流记录器：spawn 站点喂入字节，超过上限时从头部丢弃。
 * 任务结算时调用 closeAll 将全部流标记为关闭（open=false）。
 */
export class IdeJobStreamRecorder implements IdeJobPipeStreams {
  /** 流表（按注册顺序的序号寻址） */
  private readonly streams: Array<{
    producer: string;
    consumer: string;
    chunks: Buffer[];
    /** 当前保留字节数 */
    bytes: number;
    /** 累计字节数（含丢弃） */
    total: number;
    /** 头部已丢弃字节数 */
    dropped: number;
    open: boolean;
  }> = [];

  /**
   * @param maxBytesPerStream 单流尾部保留上限（字节；缺省 512KB）
   */
  constructor(private readonly maxBytesPerStream: number = 512 * 1024) {}

  /**
   * 注册一条流。
   * @param producer 生产者描述
   * @param consumer 消费者描述
   * @returns 流序号（/streams/<n> 寻址键）
   */
  add(producer: string, consumer: string): number {
    this.streams.push({
      producer,
      consumer,
      chunks: [],
      bytes: 0,
      total: 0,
      dropped: 0,
      open: true,
    });
    return this.streams.length - 1;
  }

  /**
   * 追加一段字节；超出尾部上限时从头部丢弃（记录丢弃量供读取端提示）。
   * @param id 流序号
   * @param chunk 字节块
   */
  append(id: number, chunk: Buffer): void {
    const stream = this.streams[id];
    if (!stream) return;
    stream.chunks.push(chunk);
    stream.bytes += chunk.length;
    stream.total += chunk.length;
    while (stream.bytes > this.maxBytesPerStream && stream.chunks.length > 0) {
      const head = stream.chunks[0];
      const excess = stream.bytes - this.maxBytesPerStream;
      if (head.length <= excess) {
        stream.chunks.shift();
        stream.bytes -= head.length;
        stream.dropped += head.length;
      } else {
        stream.chunks[0] = head.subarray(excess);
        stream.bytes -= excess;
        stream.dropped += excess;
      }
    }
  }

  /** 结算时关闭全部流（进程退出后管道不再有字节） */
  closeAll(): void {
    for (const stream of this.streams) {
      stream.open = false;
    }
  }

  /** 列举全部流 */
  list(): IdeJobStreamInfo[] {
    return this.streams.map((stream, id) => ({
      id,
      open: stream.open,
      total: stream.total,
      producer: stream.producer,
      consumer: stream.consumer,
    }));
  }

  /** 读取某条流的保留字节（start=头部丢弃量） */
  read(id: number): IdeJobStreamChunk | undefined {
    const stream = this.streams[id];
    if (!stream) return undefined;
    return { data: Buffer.concat(stream.chunks), start: stream.dropped };
  }
}

/** 后台任务行（投递与查询的单一数据载体） */
export interface IdeAsyncJob {
  id: string;
  /** 归属线程（投递路由与批量取消的键；proc:// 归属隔离判据） */
  threadId: string;
  /** 归属 owner（结算屏障与有界回收的键；缺省等于线程 id） */
  ownerId: string;
  type: IdeAsyncJobType;
  status: 'running' | 'completed' | 'failed' | 'cancelled';
  startTime: number;
  /** 结算时刻（running 时缺省；endTime - startTime = 冻结运行时长） */
  endTime?: number;
  /** 任务标签（命令摘要，渲染层卡片与 notice 文案共用） */
  label: string;
  /** 任务完整命令文本（用于按程序分解；缺省时回退到标签） */
  commandText?: string;
  /** 任务意图（用户可读的命令目的，后台任务面板展示） */
  intent?: string;
  /** 归属代理 id（主代理缺省；子代理任务为子任务 id；任务树与文件变更归因键） */
  agentId?: string;
  /** 任务截止时间（有限超时任务），无超时任务缺省 */
  deadlineAt?: number;
  abortController: AbortController;
  /** 完成结果文本（工作体 resolve 值） */
  resultText?: string;
  /** 失败原因文本（工作体 reject 或中止原因） */
  errorText?: string;
  /** 结果是否已投递（consumed 回收判据） */
  delivered: boolean;
  /** 派发该命令的对话轮所用模型 id（投递轮透传，防回落默认模型） */
  modelId?: string;
  /** 保留的管道流（注册时由 spawn 站点挂载；proc://<id>/streams 读取） */
  streams?: IdeJobPipeStreams;
  /**
   * 仅观察的后台作业（如命令自带的 `&`/`nohup` 后台进程）：
   * 计入 proc:// 列举与可终止，但不自动投递结果、不阻塞后续轮齐活判定。
   */
  observeOnly?: boolean;
}

/**
 * 被驱逐任务的墓碑：任务行回收后按 id 仍可查到的结果去向。
 * 仅记录回收瞬间的真实字段，不补造运行态信息。
 */
export interface IdeEvictedJob {
  /** 任务 id */
  id: string;
  /** 任务类型 */
  type: IdeAsyncJobType;
  /** 任务标签 */
  label: string;
  /** 归属线程 */
  threadId: string;
  /** 归属 owner（跨 owner 查询的隔离键） */
  ownerId?: string;
  /** 回收前的结算状态 */
  status: IdeAsyncJob['status'];
  /** 结算时刻（未落行时缺省） */
  endTime?: number;
  /** 回收瞬间结果是否已投递或已被前台消费 */
  delivered: boolean;
  /** 回收原因：expired=保留窗口到期 / cleared=owner 主动清理 */
  reason: 'expired' | 'cleared';
  /** 回收时刻 */
  evictedAt: number;
}

/** 墓碑类型的简写别名（对外查询/展示使用） */
export type EvictedJob = IdeEvictedJob;

/** 任务查询/清理过滤条件（按 owner 隔离，省略则查看全部） */
export interface IdeAsyncJobFilter {
  /** 归属 owner */
  ownerId?: string;
}

/** 任务工作体：接收任务自己的中止信号，resolve 为最终结果文本 */
export type IdeAsyncJobRunner = (signal: AbortSignal) => Promise<string>;

/** 投递 sink 载荷：自包含快照（job 行可能已被 retention 回收，投递仍须可完成） */
export interface IdeAsyncJobDeliveryInfo {
  jobId: string;
  threadId: string;
  type: IdeAsyncJobType;
  /** 结算状态（cancelled=用户中止/对话重写作废；不投递但需通知渲染层） */
  status: 'completed' | 'failed' | 'cancelled';
  startTime: number;
  label: string;
  /** 派发该命令的对话轮模型 id（投递轮透传） */
  modelId?: string;
}

/** 可投递的结算态（cancelled 任务不投递） */
export type DeliverableJobStatus = 'completed' | 'failed';

/** 可投递的任务载荷（cancelled 不进投递通道） */
export type DeliverableJobInfo = IdeAsyncJobDeliveryInfo & {
  status: DeliverableJobStatus;
};

/** 任务状态迁移事件（仅终态/起跑等状态跨越触发，进度变化不触发） */
export interface IdeJobStatusChange {
  /** 任务 id */
  jobId: string;
  /** 归属线程 */
  threadId: string;
  /** 归属 owner */
  ownerId: string;
  /** 迁移后的状态 */
  status: IdeAsyncJob['status'];
}

/** owner 级有界回收结果 */
export interface IdeAsyncJobReapResult {
  /** 是否在截止时间内全部结算 */
  settled: boolean;
  /** 截止时仍未结算的任务 id */
  pendingJobIds: string[];
  /** 完成信号（截止后仍继续等待真实结算） */
  completion: Promise<void>;
}

/** 单个线程的投递队列状态（线程内 FIFO；delivering 表示该线程有在途投递） */
export interface IdeDeliveryThreadState {
  /** 归属线程 */
  threadId: string;
  /** 该线程待投递条目数（含在途与退避等待） */
  pending: number;
  /** 该线程是否有投递在途 */
  delivering: boolean;
}

/** 投递状态快照（关闭排空与可观测查询的单一载体） */
export interface IdeDeliveryState {
  /** 待投递条目总数（含在途与退避等待） */
  pending: number;
  /** 是否仍有待排空的投递 */
  pendingDeliveries: boolean;
  /** 按线程分组的队列深度快照 */
  threads: IdeDeliveryThreadState[];
}

/** 有界排空结果 */
export interface IdeDeliveryDrainResult {
  /** 是否在截止时间内排空全部待投递条目 */
  drained: boolean;
  /** 截止时仍未投递的任务 id（沿用各线程 FIFO 顺序） */
  pendingJobIds: string[];
  /** 截止时待投递条目总数 */
  remaining: number;
}

/** 投递 sink：线程空闲时被调用；抛错表示本轮投递失败（触发退避重试） */
export type IdeAsyncJobDeliverySink = (
  info: DeliverableJobInfo,
  text: string,
) => Promise<void>;

/** 任务日志钩子（宿主注入；不注入时纯内存运行） */
export interface IdeAsyncJobJournalHooks {
  /** 记录任务开始 */
  start(input: {
    id: string;
    threadId: string;
    type: IdeAsyncJobType;
    label: string;
    modelId?: string;
    createdAt: number;
  }): void;
  /** 批量心跳 */
  heartbeat(ids: readonly string[], now: number): void;
  /** 记录结算 */
  settle(id: string, status: DeliverableJobStatus | 'cancelled', now: number): void;
  /** 记录结果已投递或已被前台快照消费（重启对账只补未投递结果） */
  deliver?(id: string, now: number): void;
}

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
  /** 状态迁移通知（仅状态跨越触发；宿主负责合帧推送，可选） */
  onJobsChanged?: (changes: readonly IdeJobStatusChange[]) => void;
  /** 任务日志钩子（可选：落盘与重启恢复的数据源） */
  journal?: IdeAsyncJobJournalHooks;
  /** 心跳间隔（毫秒，缺省 15 秒） */
  heartbeatMs?: number;
}

/** 待投递条目（自包含快照 + 重试退避状态机；job 行回收不影响投递完成） */
interface PendingDelivery {
  info: DeliverableJobInfo;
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
/** 投递排空默认等待上限（有界，避免关闭时无限阻塞） */
const DEFAULT_DELIVERY_DRAIN_TIMEOUT_MS = 3_000;
/** 墓碑保留上限（超出后按回收顺序淘汰最旧记录） */
const EVICTED_JOB_LIMIT = 256;

export class IdeAsyncJobManagerCore {
  private readonly jobs = new Map<string, IdeAsyncJob>();
  /** 已驱逐任务墓碑（按回收顺序插入，超出上限淘汰最旧） */
  private readonly evicted = new Map<string, IdeEvictedJob>();
  /** 按线程分组的待投递队列：线程内 FIFO，线程间并行，避免单个长线程阻塞其他线程 */
  private readonly pendingDeliveries = new Map<string, PendingDelivery[]>();
  private readonly evictionTimers = new Map<string, ReturnType<typeof setTimeout>>();
  private readonly opts: Required<Omit<IdeAsyncJobManagerOptions, 'retryBaseMs' | 'retryMaxMs' | 'maxRunningJobs' | 'retentionMs' | 'consumedEvictionMs' | 'onSettle' | 'onJobsChanged' | 'journal' | 'heartbeatMs'>> & {
    maxRunningJobs: number;
    retentionMs: number;
    consumedEvictionMs: number;
    retryBaseMs: number;
    retryMaxMs: number;
    heartbeatMs: number;
    onSettle?: (info: IdeAsyncJobDeliveryInfo) => void;
    onJobsChanged?: (changes: readonly IdeJobStatusChange[]) => void;
    journal?: IdeAsyncJobJournalHooks;
  };
  private counter = 0;
  private disposed = false;
  /** 关闭收口中标记：拒绝新任务但仍允许已完成结果进入投递并排空 */
  private closing = false;
  /** 投递进度等待者：队列推进/清空时唤醒 drain 的有界等待 */
  private readonly deliveryProgressWaiters = new Set<() => void>();
  /** 各线程投递在途标记（防重入：同一线程队头条目只投递一次，跨线程互不阻塞） */
  private readonly deliveringThreads = new Set<string>();
  /** 已确认（抑制自动投递）的任务 id 集：前台快照/竞速已把结果交给模型 */
  private readonly acknowledgedJobs = new Set<string>();
  /** 被前台快照取代的排队推送 id 集：用于投递文案区分「快照接管」与「迟到结果」 */
  private readonly supersededDeliveries = new Set<string>();
  /** 模型正在盯（轮询）的任务 id 集：盯住期间不自动投递，避免与前台读取重复 */
  private readonly watchedJobs = new Set<string>();
  /** watch 抑制窗口定时器（到期自动解抑并补投递） */
  private readonly watchTimers = new Map<string, ReturnType<typeof setTimeout>>();
  /** 任务结算 Promise（consumeJobResultWhenSettled 结算挂钩子用） */
  private readonly jobPromises = new Map<string, Promise<void>>();
  /** 已推送过的任务状态（仅状态跨越时推送，防重复事件） */
  private readonly notifiedStatuses = new Map<string, IdeAsyncJob['status']>();
  /** 每线程任务变更订阅：结算/取消时即时唤醒等待方，避免轮询延迟 */
  private readonly threadJobListeners = new Map<string, Set<() => void>>();
  /** 心跳定时器（仅注入 journal 时启用） */
  private heartbeatTimer: ReturnType<typeof setInterval> | null = null;

  constructor(options: IdeAsyncJobManagerOptions) {
    this.opts = {
      onDeliver: options.onDeliver,
      onSettle: options.onSettle,
      ...(options.onJobsChanged ? { onJobsChanged: options.onJobsChanged } : {}),
      maxRunningJobs: options.maxRunningJobs ?? MAX_RUNNING_JOBS,
      retentionMs: options.retentionMs ?? RETENTION_MS,
      consumedEvictionMs: options.consumedEvictionMs ?? CONSUMED_EVICTION_MS,
      retryBaseMs: options.retryBaseMs ?? RETRY_BASE_MS,
      retryMaxMs: options.retryMaxMs ?? RETRY_MAX_MS,
      heartbeatMs: options.heartbeatMs ?? 15_000,
      ...(options.journal ? { journal: options.journal } : {}),
    };
  }

  /** 启动运行中心跳（无 journal 时跳过） */
  private ensureHeartbeatTimer(): void {
    if (!this.opts.journal || this.heartbeatTimer) {
      return;
    }
    this.heartbeatTimer = setInterval(() => {
      const ids = [...this.jobs.values()]
        .filter((job) => job.status === 'running')
        .map((job) => job.id);
      if (ids.length === 0) {
        this.clearHeartbeatTimer();
        return;
      }
      this.opts.journal?.heartbeat(ids, Date.now());
    }, this.opts.heartbeatMs);
    const timer = this.heartbeatTimer as { unref?: () => void };
    timer.unref?.();
  }

  /** 停止心跳 */
  private clearHeartbeatTimer(): void {
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
  }

  /**
   * 注册后台任务并立即启动工作体；同时运行数达上限时返回 null（调用方回退前台直跑，
   * atCapacity 语义：不排队等待，避免用户感知为卡死）。
   */
  register(input: {
    threadId: string;
    /** 归属 owner（缺省等于线程 id；结算屏障与有界回收的键） */
    ownerId?: string;
    type?: IdeAsyncJobType;
    label: string;
    /** 任务完整命令文本（用于按程序分解；缺省时回退到标签） */
    commandText?: string;
    /** 任务意图（用户可读的命令目的，后台任务面板展示） */
    intent?: string;
    /** 归属代理 id（主代理缺省；子代理任务为子任务 id；任务树与文件变更归因键） */
    agentId?: string;
    /** 派发该命令的对话轮模型 id（投递轮透传） */
    modelId?: string;
    /** 保留的管道流（可选；转后台时由 spawn 站点挂载 stdout/stderr 记录器） */
    streams?: IdeJobPipeStreams;
    /** 仅观察作业标记（后台自起进程；不自动投递、不阻塞齐活判定） */
    observeOnly?: boolean;
    /** 命令超时毫秒（null 表示无超时；有限值写入截止时间用于进度展示） */
    timeoutMs?: number | null;
    run: IdeAsyncJobRunner;
  }): IdeAsyncJob | null {
    if (this.disposed || this.closing) {
      return null;
    }
    const runningCount = [...this.jobs.values()].filter(
      (j) => j.status === 'running',
    ).length;
    if (runningCount >= this.opts.maxRunningJobs) {
      return null;
    }
    this.counter += 1;
    const startTime = Date.now();
    const ownerId = input.ownerId?.trim() || input.threadId;
    const job: IdeAsyncJob = {
      id: `job_${startTime.toString(36)}_${this.counter}`,
      threadId: input.threadId,
      ownerId,
      type: input.type ?? 'bash',
      status: 'running',
      startTime,
      label: input.label,
      abortController: new AbortController(),
      delivered: false,
      ...(input.commandText ? { commandText: input.commandText } : {}),
      ...(input.intent ? { intent: input.intent } : {}),
      ...(input.agentId ? { agentId: input.agentId } : {}),
      ...(typeof input.timeoutMs === 'number' && input.timeoutMs > 0
        ? { deadlineAt: startTime + input.timeoutMs }
        : {}),
      ...(input.modelId ? { modelId: input.modelId } : {}),
      ...(input.streams ? { streams: input.streams } : {}),
      ...(input.observeOnly ? { observeOnly: true } : {}),
    };
    // info 同 id 新行覆盖旧墓碑，避免已复活任务仍被当作已驱逐
    this.evicted.delete(job.id);
    this.jobs.set(job.id, job);
    // info 起跑也是一次状态迁移：宿主据此把新任务加入运行中列表
    this.notifyJobTransition(job);
    // info 落盘记录（宿主注入 journal 时；不落命令正文与输出）
    // info 仅观察作业不落盘：进程跨重启不可回收，恢复时无需补投结果
    if (!job.observeOnly) {
      this.opts.journal?.start({
        id: job.id,
        threadId: job.threadId,
        type: job.type,
        label: job.label,
        ...(job.modelId ? { modelId: job.modelId } : {}),
        createdAt: job.startTime,
      });
    }
    this.ensureHeartbeatTimer();
    // info 工作体独立成 Promise：转后台后仍继续运行；异常映射为 failed/cancelled 结算。
    // info 结算 Promise 登记入表：consumeJobResultWhenSettled 需在其结算后消费结果
    const jobPromise = input
      .run(job.abortController.signal)
      .then((text) => {
        // info 结算时刻落行（endTime - startTime = 冻结运行时长，proc:// 渲染消费）
        job.endTime = Date.now();
        // info 已取消的任务保持 cancelled：工作体忽略中止信号而正常返回时不得改回 completed
        // info （否则被取消的任务仍会产出回执，污染已被作废的对话）
        if (job.status === 'cancelled') {
          return;
        }
        job.status = 'completed';
        job.resultText = text;
      })
      .catch((err: unknown) => {
        // info 结算时刻落行（失败/中止同样冻结时长）
        job.endTime = Date.now();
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
    this.jobPromises.set(job.id, jobPromise);
    void jobPromise;
    return job;
  }

  /** 结算收口：cancelled 不投递（用户主动取消，模型经 job_status 查询获知），其余入投递队列 */
  private settle(job: IdeAsyncJob): void {
    // info 结算行统一按 retention 调度回收（未投递也不泄漏）；投递完成后改调 consumed 短窗口
    this.scheduleEviction(job.id, this.opts.retentionMs);
    // info 管道流关闭：进程退出后管道不再有字节，open 状态如实反映
    job.streams?.closeAll();
    // info 结算态归一：completed 之外的结算（failed/cancelled/running 兜底）统一按 failed 通知与投递
    // info cancelled 单列：被用户中止或对话重写作废的任务不是「失败」，通知文案须区分
    const settledStatus: 'completed' | 'failed' | 'cancelled' =
      job.status === 'completed'
        ? 'completed'
        : job.status === 'cancelled'
          ? 'cancelled'
          : 'failed';
    // info 结算落盘；最后一个运行任务结束时停心跳
    // info 仅观察作业未登盘，结算不落盘（防恢复对账误补）
    if (!job.observeOnly) {
      this.opts.journal?.settle(job.id, settledStatus, Date.now());
    }
    // info 终态迁移推送（cancelled 由 cancel 先推一次，settle 不重复推）
    this.notifyJobTransition(job);
    if (![...this.jobs.values()].some((item) => item.status === 'running')) {
      this.clearHeartbeatTimer();
    }
    // info 结算即时通知（渲染层 live 状态刷新；cancelled 也触发）
    this.opts.onSettle?.({
      jobId: job.id,
      threadId: job.threadId,
      type: job.type,
      status: settledStatus,
      startTime: job.startTime,
      label: job.label,
    });
    // info 事件唤醒该线程等待方：结算即通知，等待内核无需等下一个轮询周期
    this.notifyThreadJobs(job.threadId);
    if (job.status === 'cancelled') {
      return;
    }
    // info 统一门闸入队：被抑制（已确认/盯住/已消费）时跳过，解除抑制后由 resume/窗口到期补投递
    this.enqueueDeliveryIfEligible(job.id);
  }

  /** 结算行的投递载荷（自包含快照，job 行回收后仍可投递） */
  private buildDeliveryInfo(job: IdeAsyncJob): DeliverableJobInfo {
    const status: DeliverableJobStatus =
      job.status === 'completed' ? 'completed' : 'failed';
    return {
      jobId: job.id,
      threadId: job.threadId,
      type: job.type,
      status,
      startTime: job.startTime,
      label: job.label,
      ...(job.modelId ? { modelId: job.modelId } : {}),
    };
  }

  /**
   * 统一投递入队门闸：仅当任务已结算、结果未被消费、未被抑制、且不在队列中时入队。
   * settle / resumeDeliveries / watch 窗口到期 / 消费钩子共用，保证「恰好一次」。
   */
  private enqueueDeliveryIfEligible(jobId: string): void {
    if (this.disposed) {
      return;
    }
    const job = this.jobs.get(jobId);
    if (!job) {
      return;
    }
    if (job.status !== 'completed' && job.status !== 'failed') {
      return;
    }
    if (this.isDeliverySuppressed(jobId)) {
      return;
    }
    if (this.isDeliveryPending(jobId)) {
      return;
    }
    const text =
      job.status === 'completed' ? (job.resultText ?? '') : (job.errorText ?? '');
    const queue = this.pendingDeliveries.get(job.threadId);
    if (queue) {
      queue.push({ info: this.buildDeliveryInfo(job), text, attempt: 0 });
    } else {
      this.pendingDeliveries.set(job.threadId, [
        { info: this.buildDeliveryInfo(job), text, attempt: 0 },
      ]);
    }
    this.processDeliveryQueue(job.threadId);
  }

  /** 查询任务是否仍在某线程投递队列中（含在途条目） */
  private findDelivery(jobId: string): PendingDelivery | undefined {
    for (const queue of this.pendingDeliveries.values()) {
      const found = queue.find((entry) => entry.info.jobId === jobId);
      if (found) return found;
    }
    return undefined;
  }

  /** 按任务 id 定向移除待投递条目（跨线程查找，队列空时清理线程键） */
  private removeDelivery(jobId: string): boolean {
    for (const [threadId, queue] of this.pendingDeliveries.entries()) {
      const index = queue.findIndex((entry) => entry.info.jobId === jobId);
      if (index < 0) continue;
      queue.splice(index, 1);
      if (queue.length === 0) {
        this.pendingDeliveries.delete(threadId);
      }
      // info 队列推进即唤醒 drain 等待方（成功投递/消费/取消共用此收口）
      this.notifyDeliveryProgress();
      return true;
    }
    return false;
  }

  /** 投递队列深度统计（按线程分组的可观测快照） */
  getDeliveryQueueStats(): {
    total: number;
    threads: Array<{ threadId: string; pending: number; delivering: boolean }>;
  } {
    const threads: Array<{
      threadId: string;
      pending: number;
      delivering: boolean;
    }> = [];
    let total = 0;
    for (const [threadId, queue] of this.pendingDeliveries.entries()) {
      if (queue.length === 0) continue;
      total += queue.length;
      threads.push({
        threadId,
        pending: queue.length,
        delivering: this.deliveringThreads.has(threadId),
      });
    }
    return { total, threads };
  }

  /** 查询当前投递状态快照（总量、是否仍有待排空、按线程分组） */
  getDeliveryState(): IdeDeliveryState {
    const stats = this.getDeliveryQueueStats();
    return {
      pending: stats.total,
      pendingDeliveries: stats.total > 0,
      threads: stats.threads,
    };
  }

  /** 是否仍有未排空的投递（含在途与退避等待） */
  hasPendingDeliveries(): boolean {
    for (const queue of this.pendingDeliveries.values()) {
      if (queue.length > 0) {
        return true;
      }
    }
    return false;
  }

  /**
   * 有界排空已完成投递：等待既有投递机制按线程 FIFO 推进，超时返回未完成状态。
   * 排空路径不主动重试，避免绕过既有退避/retention/consumed 语义。
   * @param options.timeoutMs 等待上限（缺省 3000ms）
   * @returns 有界排空结果
   */
  async drainDeliveries(options?: {
    timeoutMs?: number;
  }): Promise<IdeDeliveryDrainResult> {
    const requested = options?.timeoutMs;
    // info 排空必须有界：缺省或非法（Infinity/NaN）一律回落默认上限，避免无限阻塞
    const timeoutMs =
      requested === undefined || !Number.isFinite(requested)
        ? DEFAULT_DELIVERY_DRAIN_TIMEOUT_MS
        : Math.max(requested, 0);
    const deadline = Date.now() + timeoutMs;
    for (;;) {
      const pendingJobIds = this.collectPendingDeliveryJobIds();
      if (pendingJobIds.length === 0) {
        return { drained: true, pendingJobIds: [], remaining: 0 };
      }
      const remainingMs = deadline - Date.now();
      if (remainingMs <= 0) {
        return {
          drained: false,
          pendingJobIds,
          remaining: pendingJobIds.length,
        };
      }
      // info 等待投递推进或超时：队列清空/推进时由通知即时唤醒，避免忙轮询
      await this.waitForDeliveryProgress(remainingMs);
    }
  }

  /** 收集当前全部待投递任务 id（按线程分组顺序 + 线程内 FIFO） */
  private collectPendingDeliveryJobIds(): string[] {
    const ids: string[] = [];
    for (const queue of this.pendingDeliveries.values()) {
      for (const entry of queue) {
        ids.push(entry.info.jobId);
      }
    }
    return ids;
  }

  /** 唤醒全部投递进度等待者（队列推进/清空时调用） */
  private notifyDeliveryProgress(): void {
    if (this.deliveryProgressWaiters.size === 0) {
      return;
    }
    const waiters = [...this.deliveryProgressWaiters];
    this.deliveryProgressWaiters.clear();
    for (const waiter of waiters) {
      waiter();
    }
  }

  /** 有界等待下一次投递进度（超时或进度通知时解除） */
  private waitForDeliveryProgress(timeoutMs: number): Promise<void> {
    if (timeoutMs <= 0) {
      return Promise.resolve();
    }
    return new Promise<void>((resolve) => {
      let settled = false;
      let timer: ReturnType<typeof setTimeout> | null = null;
      const finish = (): void => {
        if (settled) {
          return;
        }
        settled = true;
        if (timer !== null) {
          clearTimeout(timer);
        }
        this.deliveryProgressWaiters.delete(finish);
        resolve();
      };
      timer = setTimeout(finish, timeoutMs);
      (timer as { unref?: () => void }).unref?.();
      this.deliveryProgressWaiters.add(finish);
    });
  }

  /** 投递队列推进：线程内串行逐条尝试，失败退避重试（线程间互不阻塞） */
  private processDeliveryQueue(threadId: string): void {
    // info 防重入：该线程已有投递在途时直接返回（其完成回调会推进后续条目），
    // 避免 pending 期间新 settle 对同一队头重复触发 onDeliver 造成重复投递
    if (this.disposed || this.deliveringThreads.has(threadId)) {
      return;
    }
    const queue = this.pendingDeliveries.get(threadId);
    if (!queue || queue.length === 0) {
      this.pendingDeliveries.delete(threadId);
      return;
    }
    let entry = queue[0];
    // info 抑制感知：队头条目已被消费/确认/盯住时直接出队跳过，不进入投递
    while (entry && this.isDeliverySuppressed(entry.info.jobId)) {
      queue.shift();
      entry = queue[0];
    }
    if (!entry) {
      this.pendingDeliveries.delete(threadId);
      // info 抑制条目整队清理完毕即唤醒 drain 等待方
      this.notifyDeliveryProgress();
      return;
    }
    this.deliveringThreads.add(threadId);
    // info 语义：job 行可能已被 retention 回收，投递仍以自包含快照完成
    this.opts
      .onDeliver(entry.info, entry.text)
      .then(() => {
        this.deliveringThreads.delete(threadId);
        // info 按 jobId 定向移除队头（cancel 可能在在途期间 splice 队列，盲 shift 会错删）
        this.removeDelivery(entry.info.jobId);
        const job = this.jobs.get(entry.info.jobId);
        if (job && job.delivered !== true) {
          job.delivered = true;
          // info 投递成功落盘：重启对账据此跳过已投递结果，避免重复补投
          this.opts.journal?.deliver?.(job.id, Date.now());
          // info 强制改调 consumed 短窗口（覆盖结算时的 retention 长窗口计时器）
          this.scheduleEviction(job.id, this.opts.consumedEvictionMs, true);
        }
        this.processDeliveryQueue(threadId);
      })
      .catch(() => {
        this.deliveringThreads.delete(threadId);
        // info 指数退避 + 上限封顶（base 500ms / max 30s）：线程忙时等待空闲后重试
        entry.attempt += 1;
        if (entry.attempt >= MAX_DELIVERY_ATTEMPTS) {
          // info 死信：超限丢弃（线程长期不可达，行按 retention 自然回收）
          this.removeDelivery(entry.info.jobId);
          this.processDeliveryQueue(threadId);
          return;
        }
        const backoff = Math.min(
          this.opts.retryMaxMs,
          this.opts.retryBaseMs * 2 ** (entry.attempt - 1),
        );
        const timer = setTimeout(
          () => this.processDeliveryQueue(threadId),
          backoff,
        );
        (timer as { unref?: () => void }).unref?.();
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
      this.evictJob(jobId, 'expired');
    }, delayMs);
    this.evictionTimers.set(jobId, timer);
  }

  /**
   * 回收单条任务行；reason 缺省时不留墓碑（仅供内部清理使用）。
   * 墓碑记录回收瞬间的 owner/状态/投递标记，供按 id 查询结果去向。
   */
  private evictJob(jobId: string, reason?: IdeEvictedJob['reason']): boolean {
    const timer = this.evictionTimers.get(jobId);
    if (timer !== undefined) {
      clearTimeout(timer);
      this.evictionTimers.delete(jobId);
    }
    this.acknowledgedJobs.delete(jobId);
    this.supersededDeliveries.delete(jobId);
    this.unwatchJob(jobId);
    const job = this.jobs.get(jobId);
    if (job && reason) {
      // info 同 id 重新入表时移到队尾，保证上限淘汰顺序按最近一次回收时间
      this.evicted.delete(jobId);
      this.evicted.set(jobId, {
        id: job.id,
        type: job.type,
        label: job.label,
        threadId: job.threadId,
        ownerId: job.ownerId,
        status: job.status,
        ...(job.endTime !== undefined ? { endTime: job.endTime } : {}),
        delivered: job.delivered === true,
        reason,
        evictedAt: Date.now(),
      });
      while (this.evicted.size > EVICTED_JOB_LIMIT) {
        const oldest = this.evicted.keys().next().value;
        if (oldest === undefined) {
          break;
        }
        this.evicted.delete(oldest);
      }
    }
    this.jobs.delete(jobId);
    this.jobPromises.delete(jobId);
    this.notifiedStatuses.delete(jobId);
    return job !== undefined;
  }

  /**
   * 立即回收匹配的已结算任务（completed/failed），并清空其待投递条目，
   * 避免旧会话结果被注入后续对话；返回实际回收条数。
   * @param filter 归属过滤（省略时清理全部 owner）
   */
  evictCompletedJobs(filter?: IdeAsyncJobFilter): number {
    let evicted = 0;
    for (const job of [...this.jobs.values()]) {
      if (job.status !== 'completed' && job.status !== 'failed') {
        continue;
      }
      if (filter && job.ownerId !== filter.ownerId) {
        continue;
      }
      // info 先抑制并移除排队投递，再落墓碑（在途 sink 无法撤回，仅清队列）
      this.acknowledgeDeliveries([job.id]);
      if (this.evictJob(job.id, 'cleared')) {
        evicted += 1;
      }
    }
    return evicted;
  }

  /**
   * 按 id 查询已驱逐任务墓碑。
   * @param jobId 任务 id
   * @param filter 归属过滤；与墓碑 owner 不一致时视为不存在
   */
  getEvictedJob(
    jobId: string,
    filter?: IdeAsyncJobFilter,
  ): IdeEvictedJob | undefined {
    const record = this.evicted.get(jobId);
    if (!record) {
      return undefined;
    }
    if (filter && record.ownerId !== filter.ownerId) {
      return undefined;
    }
    return { ...record };
  }

  /**
   * 列出已驱逐任务墓碑（最近回收的靠前）。
   * @param filter 归属过滤；省略时返回全部 owner
   */
  getEvictedJobs(filter?: IdeAsyncJobFilter): IdeEvictedJob[] {
    const records = [...this.evicted.values()].reverse();
    return (filter
      ? records.filter((record) => record.ownerId === filter.ownerId)
      : records
    ).map((record) => ({ ...record }));
  }

  /**
   * 订阅线程的任务变更（结算/取消）：返回注销函数，供等待方事件唤醒。
   * @param threadId 线程 id
   * @param listener 变更回调
   * @returns 注销函数（幂等）
   */
  subscribeJobs(threadId: string, listener: () => void): () => void {
    let listeners = this.threadJobListeners.get(threadId);
    if (!listeners) {
      listeners = new Set();
      this.threadJobListeners.set(threadId, listeners);
    }
    listeners.add(listener);
    return () => {
      const current = this.threadJobListeners.get(threadId);
      if (!current) {
        return;
      }
      current.delete(listener);
      if (current.size === 0) {
        this.threadJobListeners.delete(threadId);
      }
    };
  }

  /**
   * 推送一次状态迁移（同状态重复调用不推送）。
   * @param job 任务行
   */
  private notifyJobTransition(job: IdeAsyncJob): void {
    if (this.notifiedStatuses.get(job.id) === job.status) {
      return;
    }
    this.notifiedStatuses.set(job.id, job.status);
    this.opts.onJobsChanged?.([
      {
        jobId: job.id,
        threadId: job.threadId,
        ownerId: job.ownerId,
        status: job.status,
      },
    ]);
  }

  /** 通知线程等待方：任务状态已变更（结算/取消） */
  private notifyThreadJobs(threadId: string): void {
    const listeners = this.threadJobListeners.get(threadId);
    if (!listeners) {
      return;
    }
    for (const listener of [...listeners]) {
      listener();
    }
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
   * 查询线程是否有「仍可能唤醒后续轮」的运行中任务：出队齐活判定与回合 awaitingAsyncWork 标记共用。
   * 语义：投递已被抑制的任务不计入（模型已确认 / 正在盯 / 结果已消费 / 仅观察不投递），不会再唤醒本轮。
   * 仅观察作业（命令自起的 `&`/`nohup` 后台进程）不阻塞齐活判定；
   * 其余后台任务一律计入齐活判定，不按命令文本形态或运行时长豁免。
   */
  hasRunningJobsForThread(threadId: string): boolean {
    for (const job of this.jobs.values()) {
      if (job.threadId !== threadId || job.status !== 'running') {
        continue;
      }
      if (this.isDeliverySuppressed(job.id)) {
        continue;
      }
      return true;
    }
    return false;
  }

  /**
   * 列出某线程当前运行中的后台任务快照（归档活动检查只读取 id 与标签）。
   * @param threadId 所属线程 id
   * @returns 任务行浅拷贝
   */
  listRunningJobsForThread(threadId: string): IdeAsyncJob[] {
    /** 该线程仍在运行的任务 */
    const rows: IdeAsyncJob[] = [];
    for (const job of this.jobs.values()) {
      if (job.threadId === threadId && job.status === 'running') {
        rows.push({ ...job });
      }
    }
    return rows;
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
    this.removeDelivery(jobId);
    // info 前台已消费即等同投递完成：落盘标记避免重启后重复补投
    this.opts.journal?.deliver?.(jobId, Date.now());
    // info 消费即解除既有抑制（确认/盯住），改调 consumed 短窗口回收
    this.acknowledgedJobs.delete(jobId);
    this.unwatchJob(jobId);
    this.scheduleEviction(jobId, this.opts.consumedEvictionMs, true);
    return true;
  }

  /** 结果是否仍排在自动投递队列中（含在途投递） */
  isDeliveryPending(jobId: string): boolean {
    return this.findDelivery(jobId) !== undefined;
  }

  /** 投递是否被抑制（已消费 / 已确认 / 模型正在盯 / 仅观察不投递） */
  isDeliverySuppressed(jobId: string): boolean {
    return (
      this.jobs.get(jobId)?.delivered === true ||
      this.jobs.get(jobId)?.observeOnly === true ||
      this.acknowledgedJobs.has(jobId) ||
      this.watchedJobs.has(jobId)
    );
  }

  /**
   * 标记任务被模型盯住（前台轮询）：盯住期间不自动投递（避免与前台读取重复）。
   * watch 有界窗口（WATCH_WINDOW_MS），到期自动解抑；若任务已结算且未消费则补投递。
   */
  watchJobs(jobIds: string[]): number {
    let added = 0;
    for (const rawId of jobIds) {
      const jobId = rawId.trim();
      if (!jobId || this.watchedJobs.has(jobId)) {
        continue;
      }
      this.watchedJobs.add(jobId);
      added += 1;
      const timer = this.watchTimers.get(jobId);
      if (timer !== undefined) {
        clearTimeout(timer);
      }
      // info 抑制窗口取 retention 的一半（必须小于 retention：到期补投递需赶在任务行回收前）
      const watchWindowMs = Math.max(1, Math.floor(this.opts.retentionMs / 2));
      const newTimer = setTimeout(() => {
        this.watchTimers.delete(jobId);
        this.watchedJobs.delete(jobId);
        // info 窗口到期：解抑后若已结算未消费则补投递（防模型盯一眼后不再读导致结果滞留）
        this.enqueueDeliveryIfEligible(jobId);
      }, watchWindowMs);
      if (typeof newTimer.unref === 'function') {
        newTimer.unref();
      }
      this.watchTimers.set(jobId, newTimer);
    }
    return added;
  }

  /** 取消盯住：清除 watch 抑制与窗口定时器；解抑后已结算未消费则补投递 */
  unwatchJobs(jobIds: string[]): number {
    let removed = 0;
    for (const rawId of jobIds) {
      const jobId = rawId.trim();
      if (this.unwatchJob(jobId)) {
        removed += 1;
        this.enqueueDeliveryIfEligible(jobId);
      }
    }
    return removed;
  }

  /** 单条取消盯住（消费/到期/显式解抑共用） */
  private unwatchJob(jobId: string): boolean {
    const had = this.watchedJobs.delete(jobId);
    const timer = this.watchTimers.get(jobId);
    if (timer !== undefined) {
      clearTimeout(timer);
      this.watchTimers.delete(jobId);
    }
    return had;
  }

  /**
   * 前台竞速前抑制：从待投递队列移除并登记抑制，防止「前台已完成却仍自动投递」。
   * 若最终转后台，调用方须 resumeDeliveries 恢复恰好一次投递。
   */
  acknowledgeDeliveries(jobIds: string[]): number {
    let suppressed = 0;
    for (const rawId of jobIds) {
      const jobId = rawId.trim();
      if (!jobId || this.acknowledgedJobs.has(jobId)) {
        continue;
      }
      this.acknowledgedJobs.add(jobId);
      suppressed += 1;
      this.removeDelivery(jobId);
    }
    return suppressed;
  }

  /** 消费一组已结算结果（前台快照/列表读到即消费，抑制其自动投递） */
  consumeJobResults(jobIds: string[]): number {
    // info 先记录被取代的排队推送：确认会移除队列条目，之后再判定就分不清「接管」与「迟到」
    for (const rawId of jobIds) {
      const jobId = rawId.trim();
      if (jobId && this.isDeliveryPending(jobId)) {
        this.supersededDeliveries.add(jobId);
      }
    }
    this.acknowledgeDeliveries(jobIds);
    let consumed = 0;
    for (const rawId of jobIds) {
      const jobId = rawId.trim();
      if (!jobId) {
        continue;
      }
      const job = this.jobs.get(jobId);
      if (
        !job ||
        job.delivered ||
        job.status === 'running' ||
        job.status === 'cancelled'
      ) {
        continue;
      }
      job.delivered = true;
      // info 前台快照消费即结果已交付：落盘标记供重启对账跳过
      this.opts.journal?.deliver?.(jobId, Date.now());
      this.acknowledgedJobs.delete(jobId);
      this.unwatchJob(jobId);
      this.scheduleEviction(jobId, this.opts.consumedEvictionMs, true);
      consumed += 1;
    }
    return consumed;
  }

  /**
   * 结果是否由前台快照取代了排队中的完成推送。
   * @param jobId 任务 id
   * @returns 是否曾接管排队推送
   */
  isDeliverySuperseded(jobId: string): boolean {
    return this.supersededDeliveries.has(jobId);
  }

  /** 结算后消费：前台竞速先赢时注册，任务结算即消费结果（防竞态窗口丢消费） */
  consumeJobResultWhenSettled(jobId: string): void {
    const job = this.jobs.get(jobId);
    if (!job) {
      return;
    }
    // info 先抑制：结算瞬间的入队门闸会因抑制而跳过，避免「先入队后消费」的竞态窗口
    this.acknowledgeDeliveries([jobId]);
    if (job.status === 'running') {
      const promise = this.jobPromises.get(jobId);
      if (promise) {
        void promise.then(() => this.consumeJobResults([jobId]));
      }
      return;
    }
    this.consumeJobResults([jobId]);
  }

  /** 撤销抑制并恢复投递：真转后台时调用，保证恰好一次（前台已消费则不再投递） */
  resumeDeliveries(jobIds: string[]): void {
    for (const rawId of jobIds) {
      const jobId = rawId.trim();
      if (!jobId || !this.acknowledgedJobs.delete(jobId)) {
        continue;
      }
      this.enqueueDeliveryIfEligible(jobId);
    }
  }

  /** 丢弃某线程全部待投递条目并永久抑制后续投递（中止/线程删除联动，防已删线程复活轮次） */
  dropDeliveriesForThread(threadId: string): number {
    // info 仅清理该线程队列，其他线程的投递生命周期不受影响
    const queue = this.pendingDeliveries.get(threadId);
    const dropped = queue ? queue.length : 0;
    this.pendingDeliveries.delete(threadId);
    // info 线程队列清空即唤醒 drain 等待方（在途条目不可撤回，由 sink 自行收尾）
    this.notifyDeliveryProgress();
    // info 永久抑制：清 watch 定时器与 acknowledge 抑制表，已结算未投递任务标记 consumed，
    // info 防 watch 窗口到期/unwatch/resume 等后续通路复活投递（终止后仍触发模型输出的根因）
    for (const job of this.jobs.values()) {
      if (job.threadId !== threadId) {
        continue;
      }
      this.acknowledgedJobs.delete(job.id);
      this.unwatchJob(job.id);
      if (
        !job.delivered &&
        (job.status === 'completed' || job.status === 'failed')
      ) {
        job.delivered = true;
        // info 线程删除后的结果永不再投：落盘标记防止重启后复活
        this.opts.journal?.deliver?.(job.id, Date.now());
      }
    }
    return dropped;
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
    this.removeDelivery(jobId);
    // info 取消是可见状态迁移：推送宿主并把等待方立即唤醒
    this.notifyJobTransition(job);
    this.notifyThreadJobs(job.threadId);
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

  /** 是否处于会话关闭流程中（供外部区分会话结束与用户取消） */
  isClosing(): boolean {
    return this.closing;
  }

  /**
   * 恢复一条「进程退出前仍在运行」的任务记录：登记为失败终态并走投递通道
   *
   * @param input 恢复载荷（来自任务日志）
   * @returns 是否新建（已存在同 id 时返回 false）
   */
  restoreInterrupted(input: {
    /** 任务 id */
    id: string;
    /** 归属线程 */
    threadId: string;
    /** 任务类型 */
    type: IdeAsyncJobType;
    /** 任务标签 */
    label: string;
    /** 原开始时间 */
    startTime: number;
    /** 原轮模型 id */
    modelId?: string;
    /** 中断说明 */
    reason: string;
  }): boolean {
    if (this.jobs.has(input.id)) {
      return false;
    }
    // info 恢复行优先于同 id 旧墓碑（重启对账后以真实记录为准）
    this.evicted.delete(input.id);
    const job: IdeAsyncJob = {
      id: input.id,
      threadId: input.threadId,
      ownerId: input.threadId,
      type: input.type,
      status: 'failed',
      startTime: input.startTime,
      // info 恢复行即已结算：恢复时刻作为冻结时长的终点
      endTime: Date.now(),
      label: input.label,
      abortController: new AbortController(),
      errorText: input.reason,
      delivered: false,
      ...(input.modelId ? { modelId: input.modelId } : {}),
    };
    this.jobs.set(job.id, job);
    this.settle(job);
    return true;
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

  /**
   * 等待某 owner 的全部任务结算（运行中或取消收尾中）。
   * @param ownerId 归属 owner
   * @param options.timeoutMs 等待上限（缺省无上限）
   * @param options.excludeSuppressed 跳过自动投递已抑制的任务
   * @returns 是否在截止时间内全部结算
   */
  async waitForOwnerJobs(
    ownerId: string,
    options?: { timeoutMs?: number; excludeSuppressed?: boolean },
  ): Promise<boolean> {
    const deadline =
      options?.timeoutMs === undefined
        ? Number.POSITIVE_INFINITY
        : Date.now() + Math.max(0, options.timeoutMs);
    const awaited = new Set<string>();
    for (;;) {
      const pending = [...this.jobs.values()].filter(
        (job) =>
          job.ownerId === ownerId &&
          !awaited.has(job.id) &&
          (job.status === 'running' || job.status === 'cancelled') &&
          (options?.excludeSuppressed !== true || !this.isDeliverySuppressed(job.id)),
      );
      if (pending.length === 0) {
        return true;
      }
      for (const job of pending) {
        awaited.add(job.id);
      }
      const promises = pending
        .map((job) => this.jobPromises.get(job.id))
        .filter((promise): promise is Promise<void> => promise !== undefined);
      if (!(await this.waitForPromisesUntil(promises, deadline))) {
        return false;
      }
    }
  }

  /**
   * 取消某 owner 的全部任务并有界等待结算；超时仍返回完成信号。
   * @param ownerId 归属 owner
   * @param deadlineAt 截止时刻（毫秒）
   * @returns 有界回收结果
   */
  async cancelAndReapOwnerJobs(
    ownerId: string,
    deadlineAt: number,
  ): Promise<IdeAsyncJobReapResult> {
    this.cancelAllForOwner(ownerId);
    const timeoutMs = Math.max(0, deadlineAt - Date.now());
    const settled = await this.waitForOwnerJobs(ownerId, { timeoutMs });
    if (settled) {
      return { settled: true, pendingJobIds: [], completion: Promise.resolve() };
    }
    const pendingJobIds = [...this.jobs.values()]
      .filter(
        (job) =>
          job.ownerId === ownerId &&
          (job.status === 'running' || job.status === 'cancelled'),
      )
      .map((job) => job.id);
    const completion = this.waitForOwnerJobs(ownerId).then(() => {});
    return { settled: false, pendingJobIds, completion };
  }

  /** 取消某 owner 的全部运行中任务 */
  cancelAllForOwner(ownerId: string, reason?: string): number {
    let count = 0;
    for (const job of this.jobs.values()) {
      if (job.ownerId === ownerId && job.status === 'running') {
        this.cancel(job.id, reason);
        count += 1;
      }
    }
    return count;
  }

  /**
   * 有界等待一组结算 Promise。
   * @param promises 结算 Promise
   * @param deadline 截止时刻（毫秒；Infinity 表示不设上限）
   * @returns 是否在截止前全部结算
   */
  private async waitForPromisesUntil(
    promises: readonly Promise<void>[],
    deadline: number,
  ): Promise<boolean> {
    if (promises.length === 0) {
      return true;
    }
    if (deadline === Number.POSITIVE_INFINITY) {
      await Promise.all(promises);
      return true;
    }
    const remainingMs = deadline - Date.now();
    if (remainingMs <= 0) {
      return false;
    }
    return new Promise<boolean>((resolve) => {
      const timer = setTimeout(() => resolve(false), remainingMs);
      (timer as { unref?: () => void }).unref?.();
      void Promise.all(promises).then(
        () => {
          clearTimeout(timer);
          resolve(true);
        },
        () => {
          clearTimeout(timer);
          resolve(true);
        },
      );
    });
  }

  /**
   * 释放管理器：终止全部运行任务，最多等待 timeoutMs 完成结算与投递排空。
   * 关闭收口顺序：停止接收新任务 → 中止运行中任务 → 有界等待结算 →
   * 有界排空已完成投递 → 清理内部状态，避免直接丢弃排队中的已完成结果。
   * @param options.timeoutMs 等待上限（缺省 3000ms）
   * @returns 是否在截止前全部结算且排空
   */
  async dispose(options?: { timeoutMs?: number }): Promise<boolean> {
    const timeoutMs = Math.max(options?.timeoutMs ?? 3_000, 0);
    const deadline = Date.now() + timeoutMs;
    // info 进入关闭收口：拒绝新任务，但保留投递通路让已完成结果继续入队
    this.closing = true;
    this.clearHeartbeatTimer();
    for (const job of this.jobs.values()) {
      if (job.status === 'running') {
        job.status = 'cancelled';
        job.errorText = '会话已关闭';
        job.abortController.abort();
      }
    }
    // info 有界等待运行中任务结算（已结算结果在 settle 时进入投递队列）
    const jobsSettled = await this.waitForPromisesUntil(
      [...this.jobPromises.values()],
      deadline,
    );
    // info 有界排空已完成投递：超时未排空才进入清理，不直接丢弃排队结果
    const drainResult = await this.drainDeliveries({
      timeoutMs: Math.max(0, deadline - Date.now()),
    });
    // info 进入终态：清理全部计时器、等待者与残留内部状态
    this.disposed = true;
    this.closing = false;
    for (const timer of this.evictionTimers.values()) {
      clearTimeout(timer);
    }
    this.evictionTimers.clear();
    for (const timer of this.watchTimers.values()) {
      clearTimeout(timer);
    }
    this.watchTimers.clear();
    this.notifyDeliveryProgress();
    this.deliveryProgressWaiters.clear();
    this.jobs.clear();
    this.jobPromises.clear();
    this.notifiedStatuses.clear();
    this.acknowledgedJobs.clear();
    this.supersededDeliveries.clear();
    this.watchedJobs.clear();
    this.pendingDeliveries.clear();
    this.deliveringThreads.clear();
    this.threadJobListeners.clear();
    this.evicted.clear();
    return jobsSettled && drainResult.drained;
  }
}
