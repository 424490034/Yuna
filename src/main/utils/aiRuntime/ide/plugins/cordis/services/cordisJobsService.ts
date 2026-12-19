/**
 * cordisJobsService — cordis `ctx.jobs` 服务（宿主侧实现）。
 *
 * 职责：按官方 `JobRegistry` 契约提供进程内后台任务注册表，覆盖任务身份、
 * 会话归属隔离、生命周期状态、有界输出环、拉取泵、事件流与控制器预检。
 */
import { randomUUID } from 'node:crypto';

import { JobOutputRing, startOutputPump } from './cordisJobsService.ring';
import type {
  IdeCordisJobAppendOptions,
  IdeCordisJobErrorCode,
  IdeCordisJobEvent,
  IdeCordisJobEventListener,
  IdeCordisJobEventFilter,
  IdeCordisJobEvents,
  IdeCordisJobHandle,
  IdeCordisJobHooks,
  IdeCordisJobOutcome,
  IdeCordisJobOutputRead,
  IdeCordisJobOutputSource,
  IdeCordisJobRead,
  IdeCordisJobRegistry,
  IdeCordisJobsAgent,
  IdeCordisJobsHostContext,
  IdeCordisJobSettleCause,
  IdeCordisJobSpec,
  IdeCordisJobStatus,
  IdeCordisJobToolCall,
  IdeCordisJobView,
} from './cordisJobsService.types';

/** 默认单归属最大并发任务数 */
const DEFAULT_MAX_CONCURRENT_JOBS_PER_OWNER = 10;
/** 默认活动输出环保留字节 */
const DEFAULT_RETAIN_BYTES = 256 * 1024;
/** 默认结算后输出环保留字节 */
const DEFAULT_SETTLED_RETAIN_BYTES = 16 * 1024;
/** 默认拉取泵轮询间隔（毫秒） */
const DEFAULT_PUMP_POLL_MS = 150;

/** 后台任务错误码 */
export type { IdeCordisJobErrorCode } from './cordisJobsService.types';

/** 后台任务错误 */
export class IdeCordisJobError extends Error {
  /** 稳定错误码 */
  readonly code: IdeCordisJobErrorCode;

  /**
   * @param message 错误说明
   * @param code 错误码
   */
  constructor(message: string, code: IdeCordisJobErrorCode) {
    super(message);
    this.name = 'JobError';
    this.code = code;
  }
}

/** 注册表可调配置 */
export interface IdeCordisJobsOptions {
  /** 单归属最大并发任务数 */
  maxConcurrentJobsPerOwner?: number;
  /** 活动输出环保留字节 */
  retainBytes?: number;
  /** 结算后输出环保留字节 */
  settledRetainBytes?: number;
  /** 拉取泵轮询间隔（毫秒） */
  pumpPollMs?: number;
}

/** 已解析的归属信息 */
interface ResolvedOwner {
  /** 归属会话 id */
  readonly id: string;
  /** 归属代理 */
  readonly agent: IdeCordisJobsAgent;
}

/** 内部任务记录 */
interface JobRecord {
  /** 任务 id */
  readonly id: string;
  /** 创建工具调用标识 */
  readonly toolCall?: IdeCordisJobToolCall;
  /** 生产方类型 */
  readonly kind: string;
  /** 一行标签 */
  readonly label: string;
  /** 模型可读输出字节上限 */
  readonly outputLimitBytes?: number;
  /** 归属信息 */
  readonly owner?: ResolvedOwner;
  /** 生产方取消函数 */
  readonly cancel: (reason?: string) => void;
  /** 生命周期状态 */
  status: IdeCordisJobStatus;
  /** 输出环 */
  readonly ring: JobOutputRing;
  /** 模型消费游标 */
  modelCursor: number;
  /** 最终结果是否已交付 */
  resultDelivered: boolean;
  /** 可写阶段状态 */
  readonly state: { progress?: string; job?: JobRecord };
  /** 终态原因 */
  detail?: string;
  /** 退出码 */
  exitCode?: number;
  /** 最终结果 */
  result?: string;
  /** 注册时刻 */
  readonly startedAt: number;
  /** 结算时刻 */
  finishedAt?: number;
  /** 终止原因 */
  killReason?: string;
  /** 结算原因 */
  settleCause?: IdeCordisJobSettleCause;
  /** 结算 Promise */
  readonly settled: Promise<void>;
  /** 结算 resolve */
  readonly markSettled: () => void;
  /** 等待结算的 resolver 集合 */
  readonly waitResolvers: Set<() => void>;
  /** 拉取泵 */
  pump?: { done: Promise<void> };
  /** 每个拉取源的落盘路径 */
  readonly spillPaths: Array<string | undefined>;
}

/**
 * 判断状态是否为终态
 *
 * @param status 任务状态
 * @returns 是否终态
 */
function isTerminal(status: IdeCordisJobStatus): boolean {
  return status === 'completed' || status === 'killed' || status === 'failed';
}

/**
 * 构造等待被中止的错误
 *
 * @returns AbortError
 */
function waitAborted(): Error {
  const error = new Error('wait aborted');
  error.name = 'AbortError';
  return error;
}

/**
 * 判断值是否为对象或函数
 *
 * @param value 待判定值
 * @returns 是否可读取属性
 */
function isObjectLike(value: unknown): value is Record<string, unknown> {
  return (typeof value === 'object' && value !== null) || typeof value === 'function';
}

/**
 * 归一化代理对象
 *
 * @param value 原始值
 * @returns 代理结构面或 undefined
 */
function asAgent(value: unknown): IdeCordisJobsAgent | undefined {
  if (!isObjectLike(value)) {
    return undefined;
  }
  return value as IdeCordisJobsAgent;
}

/**
 * 复制输出事件回调
 *
 * @param options 可见范围过滤
 * @param jobOwner 任务归属 id
 * @returns 是否匹配
 */
function matchesFilter(filter: IdeCordisJobEventFilter, ownerId: string | undefined): boolean {
  if ('owner' in filter) {
    return ownerId === undefined || ownerId === filter.owner;
  }
  // info 宿主无分层作用域：all 与 scope 均投递全部任务事件
  return true;
}

/**
 * 创建 jobs 注册表实例
 *
 * @param hostCtx 宿主上下文适配面（缺省时仅提供无归属任务能力）
 * @param options 注册表可调配置
 * @returns 符合 cordis `ctx.jobs` 契约的注册表
 */
export function createCordisJobsRegistry(
  hostCtx?: IdeCordisJobsHostContext,
  options: IdeCordisJobsOptions = {},
): IdeCordisJobRegistry {
  /** 单归属最大并发任务数 */
  const maxConcurrentJobsPerOwner =
    options.maxConcurrentJobsPerOwner ?? DEFAULT_MAX_CONCURRENT_JOBS_PER_OWNER;
  /** 活动输出环保留字节 */
  const retainBytes = options.retainBytes ?? DEFAULT_RETAIN_BYTES;
  /** 结算后输出环保留字节 */
  const settledRetainBytes = options.settledRetainBytes ?? DEFAULT_SETTLED_RETAIN_BYTES;
  /** 拉取泵轮询间隔 */
  const pumpPollMs = options.pumpPollMs ?? DEFAULT_PUMP_POLL_MS;
  /** 任务表 */
  const store = new Map<string, JobRecord>();
  /** 事件订阅者 */
  const subscriptions = new Set<{
    filter: IdeCordisJobEventFilter;
    listener: IdeCordisJobEventListener;
  }>();
  /** 已挂接控制器数量（宿主自带缺省控制器） */
  let controllerCount = 1;
  /** 归属代理清理注册表 */
  const ownerCleanups = new Map<IdeCordisJobsAgent, () => unknown>();

  /**
   * 输出诊断日志
   *
   * @param message 日志文本
   */
  const warn = (message: string): void => {
    hostCtx?.warn(message);
  };

  /**
   * 解析归属会话到活跃代理
   *
   * @param session 归属会话 id
   * @returns 归属信息；未提供会话时返回 undefined
   */
  const resolveOwner = (session: string | undefined): ResolvedOwner | undefined => {
    if (session === undefined) {
      return undefined;
    }
    let agents: unknown;
    try {
      agents = hostCtx?.get('agents');
    } catch {
      agents = undefined;
    }
    const getAgent =
      isObjectLike(agents) && typeof agents.get === 'function'
        ? (agents.get as (id: string) => unknown)
        : undefined;
    if (getAgent === undefined) {
      throw new IdeCordisJobError(
        'background job ownership requires the agent registry (load @deepseek-ai/dsh-agent)',
        'JOB_OWNER_REGISTRY_UNAVAILABLE',
      );
    }
    const agent = asAgent(getAgent.call(agents, session));
    if (agent === undefined) {
      throw new IdeCordisJobError(
        `session "${session}" has no live agent (background job owner must be live)`,
        'JOB_OWNER_NOT_LIVE',
      );
    }
    const agentId = typeof agent.id === 'string' && agent.id.length > 0 ? agent.id : session;
    return { id: agentId, agent };
  };

  /**
   * 判断注册表是否已有可用控制器
   *
   * @returns 是否存在至少一个控制器
   */
  const servesOwner = (): boolean => controllerCount > 0;

  /**
   * 统计指定归属的活动任务数
   *
   * @param owner 归属信息
   * @returns running / stopping 任务数量
   */
  const activeJobCount = (owner: ResolvedOwner | undefined): number => {
    let count = 0;
    for (const job of store.values()) {
      const sameOwner = owner === undefined ? job.owner === undefined : job.owner?.agent === owner.agent;
      if (sameOwner && (job.status === 'running' || job.status === 'stopping')) {
        count += 1;
      }
    }
    return count;
  };

  /**
   * 投影任务为只读视图
   *
   * @param job 任务记录
   * @returns 全新投影对象
   */
  const view = (job: JobRecord): IdeCordisJobView => {
    const owner = job.owner?.id;
    const spillPaths = [...new Set(job.spillPaths.filter((path): path is string => path !== undefined))];
    return {
      id: job.id,
      kind: job.kind,
      label: job.label,
      ...(owner !== undefined ? { owner } : {}),
      ...(job.outputLimitBytes !== undefined ? { outputLimitBytes: job.outputLimitBytes } : {}),
      status: job.status,
      ...(job.state.progress !== undefined ? { progress: job.state.progress } : {}),
      ...(job.detail !== undefined ? { detail: job.detail } : {}),
      ...(job.exitCode !== undefined ? { exitCode: job.exitCode } : {}),
      startedAt: job.startedAt,
      ...(job.finishedAt !== undefined ? { finishedAt: job.finishedAt } : {}),
      output: {
        total: job.ring.total,
        earliest: job.ring.earliest,
        ...(spillPaths.length > 0 ? { spillPaths } : {}),
      },
    };
  };

  /**
   * 向匹配订阅者投递事件（单个订阅者异常被隔离）
   *
   * @param event 事件对象
   * @param owner 任务归属
   */
  const emit = (event: IdeCordisJobEvent, owner: ResolvedOwner | undefined): void => {
    for (const subscription of subscriptions) {
      if (!matchesFilter(subscription.filter, owner?.id)) {
        continue;
      }
      try {
        subscription.listener(event);
      } catch (error) {
        warn(`jobs: event listener threw on ${event.type}: ${String(error)}`);
      }
    }
  };

  /**
   * 广播输出增长事件
   *
   * @param job 任务记录
   */
  const emitOutput = (job: JobRecord): void => {
    const owner = job.owner?.id;
    emit(
      {
        type: 'output',
        id: job.id,
        ...(owner !== undefined ? { owner } : {}),
        total: job.ring.total,
      },
      job.owner,
    );
  };

  /**
   * 记录任务生命周期会话事件
   *
   * @param job 任务记录
   * @param settlement 结算附加字段
   */
  const recordSessionEvent = (
    job: JobRecord,
    settlement?: {
      finishedAt: number;
      status: IdeCordisJobOutcome['status'];
      cause: IdeCordisJobSettleCause;
      producerReported: boolean;
      detail?: string;
    },
  ): void => {
    const owner = job.owner;
    if (owner === undefined) {
      return;
    }
    const append = owner.agent.session?.append;
    if (typeof append !== 'function') {
      return;
    }
    const data = {
      jobId: job.id,
      owner: owner.id,
      kind: job.kind,
      label: job.label,
      startedAt: job.startedAt,
      ...(job.toolCall !== undefined ? { toolCall: job.toolCall } : {}),
    };
    try {
      if (settlement === undefined) {
        append.call(owner.agent.session, 'job/registered', data);
      } else {
        append.call(owner.agent.session, 'job/settled', { ...data, ...settlement });
      }
    } catch (error) {
      warn(`jobs: failed to record lifecycle for ${job.id}: ${String(error)}`);
    }
  };

  /**
   * 查询任务并校验调用方访问权
   *
   * @param id 任务 id
   * @param caller 调用方会话 id
   * @returns 任务记录
   */
  const expect = (id: string, caller?: string): JobRecord => {
    const job = store.get(id);
    if (job === undefined) {
      throw new IdeCordisJobError(`unknown job ${id}`, 'JOB_NOT_FOUND');
    }
    if (job.owner !== undefined && job.owner.id !== caller) {
      throw new IdeCordisJobError(`job ${job.id} belongs to another session`, 'JOB_FOREIGN_SESSION');
    }
    return job;
  };

  /**
   * 追加输出块到输出环（结算后丢弃生产方写入）
   *
   * @param params.state 阶段状态
   * @param params.ring 输出环
   * @param params.text 块文本
   * @param params.appendOptions 追加选项
   * @param params.writer 写入来源
   */
  const appendRing = (params: {
    state: { job?: JobRecord };
    ring: JobOutputRing;
    text: string;
    appendOptions: IdeCordisJobAppendOptions | undefined;
    writer: 'producer' | 'pump';
  }): void => {
    const { state, ring, text, appendOptions, writer } = params;
    const job = state.job;
    if (job !== undefined && isTerminal(job.status)) {
      if (writer === 'producer') {
        warn(`jobs: append to settled job ${job.id} dropped`);
      }
      return;
    }
    if (!ring.append(text, appendOptions, retainBytes)) {
      return;
    }
    if (job !== undefined) {
      emitOutput(job);
    }
  };

  /**
   * 更新实时进度行（结算后丢弃）
   *
   * @param state 阶段状态
   * @param line 进度文本
   */
  const updateProgress = (state: { progress?: string; job?: JobRecord }, line: string): void => {
    const job = state.job;
    if (job !== undefined && isTerminal(job.status)) {
      warn(`jobs: progress update on settled job ${job.id} dropped`);
      return;
    }
    state.progress = line;
    if (job !== undefined) {
      emit({ type: 'progress', job: view(job) }, job.owner);
    }
  };

  /**
   * 包装输出源：单个源抛错后视为耗尽，避免泵因异常冻结
   *
   * @param job 任务记录
   * @param source 原始输出源
   * @returns 受保护输出源
   */
  const guardSource = (job: JobRecord, source: IdeCordisJobOutputSource): IdeCordisJobOutputSource => {
    /** 源是否已失效 */
    let failed = false;
    return {
      ...(source.channel !== undefined ? { channel: source.channel } : {}),
      read: (fromByte: number) => {
        if (failed) {
          return { text: '', nextOffset: fromByte, lossy: false };
        }
        try {
          return source.read(fromByte);
        } catch (error) {
          failed = true;
          warn(`jobs: output source for ${job.id} failed; its stream stops here: ${String(error)}`);
          return { text: '', nextOffset: fromByte, lossy: false };
        }
      },
    };
  };

  /**
   * 提交结算（first-wins）：释放等待者后广播 settled 与 output
   *
   * @param params.job 任务记录
   * @param params.outcome 终态结果
   * @param params.cause 结算原因
   * @param params.producerReported 是否由生产方主动上报终态
   */
  const settle = (params: {
    job: JobRecord;
    outcome: IdeCordisJobOutcome;
    cause: IdeCordisJobSettleCause;
    producerReported: boolean;
  }): void => {
    const { job, outcome, cause, producerReported } = params;
    if (isTerminal(job.status)) {
      return;
    }
    job.status = outcome.status;
    if (outcome.status === 'killed' && job.killReason !== undefined) {
      job.detail =
        outcome.detail !== undefined ? `${outcome.detail}; ${job.killReason}` : job.killReason;
    } else if (outcome.detail !== undefined) {
      job.detail = outcome.detail;
    }
    job.state.progress = undefined;
    job.exitCode = outcome.exitCode;
    job.result = outcome.result;
    job.finishedAt = Date.now();
    recordSessionEvent(job, {
      finishedAt: job.finishedAt,
      status: outcome.status,
      cause,
      producerReported,
      ...(job.detail !== undefined ? { detail: job.detail } : {}),
    });
    job.ring.trim(Math.max(settledRetainBytes, job.ring.total - job.modelCursor));
    const waitResolvers = [...job.waitResolvers];
    job.waitResolvers.clear();
    for (const resolveWait of waitResolvers) {
      resolveWait();
    }
    job.markSettled();
    emit(
      {
        type: 'settled',
        job: view(job),
        cause,
        awaited: waitResolvers.length > 0,
      },
      job.owner,
    );
    emitOutput(job);
  };

  /**
   * 移除任务记录并广播 removed 事件
   *
   * @param jobs 待移除任务
   */
  const drop = (jobs: readonly JobRecord[]): void => {
    for (const job of jobs) {
      store.delete(job.id);
      emit({ type: 'removed', job: view(job) }, job.owner);
    }
  };

  /**
   * 清理归属代理名下的全部任务
   *
   * @param owner 归属信息
   */
  const disposeOwned = async (owner: ResolvedOwner): Promise<void> => {
    const owned = [...store.values()].filter((job) => job.owner?.agent === owner.agent);
    cancelForTeardown(owned, 'owner disposed');
    await Promise.all(owned.map((job) => job.settled));
    drop(owned);
  };

  /**
   * 为归属代理挂接释放清理效果
   *
   * @param owner 归属信息
   */
  const ensureOwnerCleanup = (owner: ResolvedOwner | undefined): void => {
    if (owner === undefined) {
      return;
    }
    if (ownerCleanups.has(owner.agent)) {
      return;
    }
    const effect = owner.agent.ctx?.effect;
    if (typeof effect !== 'function') {
      return;
    }
    try {
      const detach = effect(
        () => async () => {
          ownerCleanups.delete(owner.agent);
          await disposeOwned(owner);
        },
        'jobs.ownerCleanup()',
      );
      if (typeof detach === 'function') {
        ownerCleanups.set(owner.agent, detach as () => unknown);
      }
    } catch (error) {
      warn(`jobs: failed to attach owner cleanup for ${owner.id}: ${String(error)}`);
    }
  };

  /**
   * 拆除期间的取消：生产方 cancel 抛错时仅强制失败记录
   *
   * @param jobs 任务集合
   * @param reason 取消原因
   */
  const cancelForTeardown = (jobs: readonly JobRecord[], reason: string): void => {
    for (const job of jobs) {
      if (isTerminal(job.status)) {
        continue;
      }
      job.settleCause = 'teardown';
      try {
        job.cancel(reason);
        job.status = 'stopping';
        emit({ type: 'stopping', job: view(job) }, job.owner);
      } catch (error) {
        const detail = `cancel threw during teardown; work may be orphaned: ${String(error)}`;
        warn(`jobs: cancel of ${job.id} threw during teardown; job record forced failed and work may be orphaned: ${String(error)}`);
        settle({
          job,
          outcome: { status: 'failed', detail },
          cause: 'teardown',
          producerReported: false,
        });
      }
    }
  };

  /** 服务卸载时清理全部任务 */
  const disposeAll = async (): Promise<void> => {
    const all = [...store.values()];
    cancelForTeardown(all, 'jobs service disposed');
    await Promise.all(all.map((job) => job.settled));
    drop(all);
    const cleanups = [...ownerCleanups.values()];
    ownerCleanups.clear();
    await Promise.all(cleanups.map((cleanup) => Promise.resolve(cleanup())));
  };

  if (hostCtx !== undefined) {
    hostCtx.effect(() => () => disposeAll(), 'jobs teardown');
  }

  /** 事件订阅面 */
  const events: IdeCordisJobEvents = {
    subscribe(filter, listener) {
      const subscription = { filter, listener };
      subscriptions.add(subscription);
      return () => {
        subscriptions.delete(subscription);
      };
    },
  };

  /** 注册表实现 */
  const registry: IdeCordisJobRegistry = {
    events,

    start(spec: IdeCordisJobSpec): string {
      const owner = resolveOwner(spec.owner);
      if (!servesOwner()) {
        throw new IdeCordisJobError(
          'background jobs unavailable: no job controller serves this agent (load @deepseek-ai/dsh-tool-jobs in its composition)',
          'JOB_CONTROLLER_UNAVAILABLE',
        );
      }
      if (typeof spec.kind !== 'string' || spec.kind.length === 0) {
        throw new Error('invalid job kind: expected a non-empty string');
      }
      if (typeof spec.label !== 'string' || spec.label.length === 0) {
        throw new Error('invalid job label: expected a non-empty string');
      }
      if (
        spec.outputLimitBytes !== undefined &&
        (!Number.isSafeInteger(spec.outputLimitBytes) || spec.outputLimitBytes <= 0)
      ) {
        throw new Error(
          `invalid outputLimitBytes: expected a positive safe integer, got ${JSON.stringify(spec.outputLimitBytes)}`,
        );
      }
      ensureOwnerCleanup(owner);
      if (activeJobCount(owner) >= maxConcurrentJobsPerOwner) {
        throw new IdeCordisJobError(
          `background job limit reached for this owner (limit: ${maxConcurrentJobsPerOwner}); use job_kill to stop an unneeded job, wait for it to finish, then retry`,
          'JOB_LIMIT_REACHED',
        );
      }
      let id = '';
      do {
        id = `${spec.kind}-${randomUUID().replace(/-/g, '').slice(0, 16)}`;
      } while (store.has(id));
      const toolCall: IdeCordisJobToolCall | undefined =
        spec.toolCall === undefined
          ? undefined
          : { callId: spec.toolCall.callId, rootCallId: spec.toolCall.rootCallId };
      const ring = new JobOutputRing();
      const state: { progress?: string; job?: JobRecord } = { progress: undefined, job: undefined };
      /** 交给生产方的任务句柄 */
      const handle: IdeCordisJobHandle = {
        id,
        append: (text, appendOptions) => {
          appendRing({ state, ring, text, appendOptions, writer: 'producer' });
        },
        updateProgress: (line) => {
          updateProgress(state, line);
        },
      };
      const hooks: IdeCordisJobHooks = spec.run(handle);
      let markSettled: () => void = () => undefined;
      const settled = new Promise<void>((resolve) => {
        markSettled = resolve;
      });
      const job: JobRecord = {
        id,
        ...(toolCall !== undefined ? { toolCall } : {}),
        kind: spec.kind,
        label: spec.label,
        ...(spec.outputLimitBytes !== undefined ? { outputLimitBytes: spec.outputLimitBytes } : {}),
        ...(owner !== undefined ? { owner } : {}),
        cancel: hooks.cancel.bind(hooks),
        status: 'running',
        ring,
        modelCursor: 0,
        resultDelivered: false,
        state,
        startedAt: Date.now(),
        settled,
        markSettled,
        waitResolvers: new Set(),
        spillPaths: [],
      };
      state.job = job;
      store.set(id, job);
      recordSessionEvent(job);
      emit({ type: 'registered', job: view(job) }, owner);
      const producerDone = hooks.done.then(
        (outcome) => ({ outcome, producerReported: true }),
        (error: unknown) => {
          warn(`jobs: job ${job.id} producer done promise rejected (producer contract violation): ${String(error)}`);
          return {
            outcome: { status: 'failed' as const, detail: String(error) },
            producerReported: false,
          };
        },
      );
      if (spec.output !== undefined && spec.output.length > 0) {
        job.pump = startOutputPump({
          sources: spec.output.map((source) => guardSource(job, source)),
          sink: {
            append: (text, appendOptions) => {
              appendRing({ state, ring, text, appendOptions, writer: 'pump' });
            },
            spill: (index, path) => {
              job.spillPaths[index] = path;
            },
          },
          pollMs: pumpPollMs,
          until: Promise.race([producerDone, settled]),
        });
      }
      void producerDone.then(async ({ outcome, producerReported }) => {
        if (job.pump !== undefined) {
          await job.pump.done;
        }
        settle({
          job,
          outcome,
          cause: job.settleCause ?? 'producer',
          producerReported,
        });
      });
      return id;
    },

    list(caller?: string): IdeCordisJobView[] {
      return [...store.values()]
        .filter((job) => job.owner === undefined || job.owner.id === caller)
        .map((job) => view(job));
    },

    get(id: string, caller?: string): IdeCordisJobView {
      return view(expect(id, caller));
    },

    read(id: string, caller?: string): IdeCordisJobRead {
      const job = expect(id, caller);
      const read = job.ring.readFrom(job.modelCursor);
      job.modelCursor = job.ring.total;
      const result = isTerminal(job.status) && !job.resultDelivered ? job.result : undefined;
      if (result !== undefined) {
        job.resultDelivered = true;
      }
      if (isTerminal(job.status)) {
        job.ring.trim(settledRetainBytes);
      }
      return {
        chunks: read.chunks,
        lossy: read.lossy,
        ...(result !== undefined ? { result } : {}),
        job: view(job),
      };
    },

    readAt(id: string, from: number, caller?: string): IdeCordisJobOutputRead {
      const job = expect(id, caller);
      if (!Number.isSafeInteger(from) || from < 0) {
        throw new Error(
          `invalid output read offset: expected a non-negative safe integer, got ${JSON.stringify(from)}`,
        );
      }
      return job.ring.readFrom(from);
    },

    kill(id: string, caller?: string, reason?: string): 'requested' | 'already-finished' {
      const job = expect(id, caller);
      if (isTerminal(job.status)) {
        return 'already-finished';
      }
      job.cancel(reason);
      job.status = 'stopping';
      if (reason !== undefined) {
        job.killReason = reason;
      }
      job.settleCause = 'kill';
      emit({ type: 'stopping', job: view(job) }, job.owner);
      return 'requested';
    },

    async wait(
      id: string,
      timeoutMs: number,
      caller?: string,
      signal?: AbortSignal,
    ): Promise<IdeCordisJobView> {
      const job = expect(id, caller);
      if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) {
        throw new Error(
          `invalid wait timeout: expected a positive number of milliseconds, got ${JSON.stringify(timeoutMs)}`,
        );
      }
      if (!isTerminal(job.status)) {
        if (signal?.aborted) {
          throw waitAborted();
        }
        await new Promise<void>((resolve, reject) => {
          let timer: ReturnType<typeof setTimeout> | undefined;
          /** 清理等待状态 */
          const cleanup = (): void => {
            job.waitResolvers.delete(onSettled);
            if (timer !== undefined) {
              clearTimeout(timer);
              timer = undefined;
            }
            signal?.removeEventListener('abort', onAbort);
          };
          /** 任务结算 */
          const onSettled = (): void => {
            cleanup();
            resolve();
          };
          /** 等待超时（不取消任务） */
          const onTimeout = (): void => {
            cleanup();
            resolve();
          };
          /** 调用方中止等待 */
          const onAbort = (): void => {
            cleanup();
            reject(waitAborted());
          };
          job.waitResolvers.add(onSettled);
          timer = setTimeout(onTimeout, timeoutMs);
          if (typeof timer.unref === 'function') {
            timer.unref();
          }
          signal?.addEventListener('abort', onAbort, { once: true });
        });
      }
      return view(job);
    },

    remove(id: string, caller?: string): void {
      const job = expect(id, caller);
      if (!isTerminal(job.status)) {
        throw new Error(
          `job ${id} is still ${job.status}; kill it and wait for settlement before removing it`,
        );
      }
      drop([job]);
    },

    attachController(): () => void {
      controllerCount += 1;
      let disposed = false;
      return () => {
        if (disposed) {
          return;
        }
        disposed = true;
        controllerCount -= 1;
      };
    },
  };

  return registry;
}
