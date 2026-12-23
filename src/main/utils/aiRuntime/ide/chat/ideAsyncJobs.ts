/**
 * IDE 后台任务接线层：管理器单例 + steer 信号注册表 + 后续轮派发泵。
 * 依赖全部注入（线程运行态查询/落库派发/事件通知），本模块不做存储与窗口操作。
 */

import {
  IdeAsyncJobManagerCore,
  type IdeAsyncJob,
  type IdeAsyncJobDeliveryInfo,
  type IdeAsyncJobJournalHooks,
  type IdeJobStatusChange,
} from './asyncJobManagerCore';
import { DEFAULT_AUTO_BACKGROUND_THRESHOLD_MS } from './asyncAutoBackground';
// info 暂停门与排队语义：暂停期 steer 保持排队，恢复后按入队序号 FIFO 投递
import { agentPauseGate } from '../../core/pause/agentPauseGate';
import {
  selectPendingSteerDeliveries,
  shouldDeferSteerDelivery,
} from '../../core/pause/pauseQueueSemantics';
// info 轮内产出队列内核：批量聚合 + 流式折入 / 空闲兜底
import { ASIDE_COMMIT, YieldQueue, type AsideSettlement } from './asyncYieldQueue';
// info 批量结果投递消息构建（单条沿用既有模板、多条合并为一条）
import {
  ASYNC_RESULT_KIND,
  ASYNC_RESULT_ORIGIN,
  buildAsyncResultBatchMessage,
  type AsyncResultEntry,
  type BuiltAsyncResultMessage,
} from './asyncResultMessage';
// info 异步通知批次消息（notify 命中行的统一投递，走同一产出队列）
import {
  ASYNC_NOTIFY_KIND,
  buildAsyncNotifyBatchMessage,
  type AsyncNotifyEntry,
  type BuiltAsyncNotifyMessage,
} from './asyncNotifyMessage';
// info 批量结果消息类型对外透传（chatRpc 落库出口签名消费）
export type { BuiltAsyncResultMessage, BuiltAsyncNotifyMessage };

/** 产出队列可承载的投递消息（后台结果 / 异步通知） */
export type BuiltAsyncMessage = BuiltAsyncResultMessage | BuiltAsyncNotifyMessage;

/** 后续轮派发条目类型：async_result=后台结果；async_notify=通知；stalled_notice=停滞提醒；steer=用户消息续跑 */
export type IdeFollowUpKind = 'async_result' | 'async_notify' | 'stalled_notice' | 'steer';

/** 后续轮派发条目（FIFO 顺序派发，等线程空闲后落库 + 开新轮） */
export interface IdeFollowUpEntry {
  kind: IdeFollowUpKind;
  threadId: string;
  /** 派发文本（投递=结果 notice；steer=用户消息原文） */
  text: string;
  /** 入队序号（单调递增；恢复后按此顺序派发，未显式提供时由入队函数分配） */
  sequence?: number;
  /** async_result 附带的任务快照（aside 消息 meta 数据源） */
  job?: Pick<
    IdeAsyncJob,
    'id' | 'type' | 'status' | 'startTime' | 'label'
  >;
  /** 投递轮透传的模型 id（回落原轮模型，防漂移默认模型） */
  modelId?: string;
  /** 结构化用户消息片段；图片与文件引用随 steer / follow-up 完整落库。 */
  parts?: unknown[];
  /** DSH 提交关联 id；steer 落库后用于证明消息已被权威历史观察 */
  dshRequestId?: string;
  /**
   * 系统事件信封（模型侧框架文本；落库 meta 供渲染层从正文剥离）。
   * 信封是写给模型的指令，不得出现在用户可见的卡片正文里。
   */
  notice?: string;
  /**
   * 投递所属对话代次（入队时刻快照）。
   * 派发前二次校验：对话边界操作（重写 / 中止 / 线程删除）推进代次后，
   * 代次不匹配的投递属于已被作废的对话，直接丢弃不开新轮。
   */
  epoch?: number;
  /**
   * 是否豁免对话代次守卫（常驻服务完成通知为真）。
   * 服务跨对话边界存活，其结束与哪一轮对话无关：对话重写后仍需送达。
   */
  epochExempt?: boolean;
}

/** 子代理任务快照视图（后台任务面板任务树与文件变更数据源） */
export interface IdeSubAgentJobView {
  /** 任务 id（同时作为任务树 agentId） */
  id: string;
  /** 任务类型（固定 task） */
  type: 'task';
  /** 任务状态（stopped 归一为 cancelled） */
  status: 'running' | 'completed' | 'failed' | 'cancelled';
  /** 任务标签 */
  label: string;
  /** 任务意图（派发提示词单行摘要） */
  intent?: string;
  /** 开始时间（毫秒） */
  startTime: number;
  /** 结束时间（毫秒） */
  endTime?: number;
  /** 归属代理 id（子任务自身 id） */
  agentId: string;
  /** 父代理 id（派发者；顶层任务缺省） */
  parentAgentId?: string;
  /** 自动重试进行态文案（运行中任务携带） */
  retryText?: string;
}

/** 宿主环境注入接口（chatRpc 初始化时装配） */
export interface IdeAsyncJobsWiring {
  /** 线程是否有运行中对话轮（投递等待空闲的判据） */
  isThreadRunning: (threadId: string) => boolean;
  /**
   * 线程是否仍存在（常驻服务完成通知的投递前提）。
   * 缺省视为存在：来源线程已删除时，投递会被队列判为失效条目而丢弃。
   */
  isThreadKnown?: (threadId: string) => boolean;
  /** 落库 aside/steer 消息并派发新轮；抛错视为本轮派发失败（重试） */
  dispatchFollowUp: (entry: IdeFollowUpEntry) => Promise<void>;
  /** live steering 轮内消费的落库（仅写历史 + 推事件，不开新轮；可选，未装配时消费侧跳过落库） */
  persistSteerConsumed?: (threadId: string, text: string, dshRequestId?: string, parts?: unknown[]) => void;
  /** 后台结果轮内消费的落库（仅写历史 + 推事件，不开新轮；可选，未装配时消费侧跳过落库） */
  persistAsyncResultConsumed?: (
    threadId: string,
    message: BuiltAsyncResultMessage,
  ) => void;
  /** 异步通知轮内消费的落库（仅写历史 + 推事件，不开新轮；可选） */
  persistAsyncNotifyConsumed?: (
    threadId: string,
    message: BuiltAsyncNotifyMessage,
  ) => void;
  /** 任务结算通知（渲染层 live 状态刷新事件；可选） */
  onJobSettled?: (info: IdeAsyncJobDeliveryInfo) => void;
  /** 状态迁移通知（仅状态跨越触发；宿主负责按窗口合帧推送；可选） */
  onJobsChanged?: (changes: readonly IdeJobStatusChange[]) => void;
  /** 外部宿主线程判定（ACP/渠道等无客户端 prompt 时不得自动开轮；可选） */
  shouldDeferAutonomousTurn?: (threadId: string) => boolean;
  /** 线程是否有在途客户端 prompt（宿主注入；缺省视为无） */
  hasClientPromptInFlight?: (threadId: string) => boolean;
  /** 任务日志钩子（落盘与重启恢复的数据源；可选） */
  journal?: IdeAsyncJobJournalHooks;
  /** 心跳间隔（毫秒；可选，缺省 15 秒） */
  journalHeartbeatMs?: number;
  /** 子代理任务视图（后台任务面板任务树；可选） */
  listSubAgentJobViews?: (threadId: string) => readonly IdeSubAgentJobView[];
}

/** 全局装配（未初始化时降级 no-op：任务不注册，前台直跑） */
let wiring: IdeAsyncJobsWiring | null = null;
/** 管理器单例（懒创建；依赖 wiring 的 sink 在派发时才触达） */
let manager: IdeAsyncJobManagerCore | null = null;

/** 每线程 steer 控制器表（同一轮多个前台等待共享一次 fire） */
const steerControllersByThread = new Map<string, Set<AbortController>>();
/** steer 信号 → 控制器（等待正常结束后主动注销，防长会话累积） */
const steerControllerBySignal = new WeakMap<AbortSignal, AbortController>();
/** 每线程后续轮队列 */
const followUpQueue = new Map<string, IdeFollowUpEntry[]>();
/** 后续轮入队序号自增器（恢复后 FIFO 排序依据） */
let followUpSequence = 0;
/** 每线程派发泵占用标记（单消费者防重复派发） */
const pumpBusy = new Set<string>();
/** 每线程轮内产出队列（后台结果 / 异步通知在轮内折入或空闲兜底唤起后续轮） */
const yieldQueueByThread = new Map<string, YieldQueue<BuiltAsyncMessage>>();
/** 外部宿主线程标记（无客户端 prompt 时后台结果暂存，不自动开轮） */
const autonomousDeferredThreads = new Set<string>();
/** 每线程暂存的后台结果（下一条 prompt 合并消费） */
const deferredResultsByThread = new Map<string, BuiltAsyncResultMessage[]>();

/**
 * 暂存一条后台结果（中止闸门/外部宿主期间不开新轮，用户下一条消息开轮时并入）。
 * @param threadId 线程 id
 * @param message 已构建的批量结果消息
 */
function bufferDeferredResult(threadId: string, message: BuiltAsyncResultMessage): void {
  const buffered = deferredResultsByThread.get(threadId) ?? [];
  buffered.push(message);
  deferredResultsByThread.set(threadId, buffered);
}

/**
 * 把待派发条目转成暂存结果（仅结果类；通知/停滞提醒无上下文承载价值，直接丢弃）。
 * 缺少任务快照的结果类条目（中止后的残留回执）同样丢弃：用户点停止后不再承接后台结果。
 * @param threadId 线程 id
 * @param entry 待派发条目
 */
function deferFollowUpEntry(threadId: string, entry: IdeFollowUpEntry): void {
  const job = entry.job;
  if (entry.kind !== 'async_result' || !job) {
    return;
  }
  bufferDeferredResult(threadId, {
    kind: ASYNC_RESULT_KIND,
    text: entry.text,
    notice: entry.notice ?? '',
    jobs: [
      {
        jobId: job.id,
        type: job.type,
        ...(job.label ? { label: job.label } : {}),
        status: job.status === 'failed' ? 'failed' : 'completed',
        startTime: job.startTime,
      },
    ],
    multiple: false,
    ...(entry.modelId ? { modelId: entry.modelId } : {}),
    origin: ASYNC_RESULT_ORIGIN,
    epoch: entry.epoch ?? getAsyncDeliveryEpoch(threadId),
    epochExempt: entry.epochExempt === true,
  });
}

/**
 * 每线程异步投递代次（对话边界操作 +1）。
 * 代次是「这段对话是否还是同一个对话」的判据：重写 / 中止 / 线程删除推进代次后，
 * 旧代次入队的回执一律判失效，避免旧 job 的回执影响新对话的模型输出。
 */
const asyncDeliveryEpochByThread = new Map<string, number>();

/** 装配宿主环境（chatRpc 模块加载时调用一次；重复调用以最后一次为准） */
export function initIdeAsyncJobs(next: IdeAsyncJobsWiring): void {
  wiring = next;
}

/**
 * 列出线程的子代理任务视图（后台任务面板任务树数据源）。
 * @param threadId 线程 id
 * @returns 子代理任务视图；宿主未装配时返回空数组
 */
export function listSubAgentJobViews(threadId: string): readonly IdeSubAgentJobView[] {
  return wiring?.listSubAgentJobViews?.(threadId) ?? [];
}

/**
 * 列出线程当前运行中的后台任务（归档活动检查的标签数据源）。
 * @param threadId 线程 id
 * @returns 任务 id 与标签；宿主未装配时为空
 */
export function listRunningAsyncJobViewsForThread(threadId: string): readonly {
  readonly id: string;
  readonly label: string;
}[] {
  /** 运行中的任务管理器；未装配时不产生活动 */
  const activeManager = getIdeAsyncJobManager();
  return activeManager
    ? activeManager.listRunningJobsForThread(threadId).map((job) => ({
        id: job.id,
        label: job.label || job.id,
      }))
    : [];
}

/**
 * 标记/解除外部宿主线程（ACP、无 UI 渠道等）
 * 标记后无在途客户端 prompt 时后台结果只暂存，等待下一条 prompt 合并。
 * @param threadId 线程 id
 * @param deferred 是否延迟自动开轮
 */
export function setAutonomousTurnDeferral(threadId: string, deferred: boolean): void {
  const key = threadId.trim();
  if (!key) {
    return;
  }
  if (deferred) {
    autonomousDeferredThreads.add(key);
  } else {
    autonomousDeferredThreads.delete(key);
  }
}

/**
 * 判定线程是否为外部宿主线程（显式标记或宿主判据）
 * @param threadId 线程 id
 * @returns 是否延迟自动开轮
 */
export function isAutonomousTurnDeferred(threadId: string): boolean {
  if (autonomousDeferredThreads.has(threadId)) {
    return true;
  }
  return wiring?.shouldDeferAutonomousTurn?.(threadId) === true;
}

// info 是否存在在途客户端 prompt（宿主未装配时视为无）
function hasClientPromptInFlight(threadId: string): boolean {
  return wiring?.hasClientPromptInFlight?.(threadId) === true;
}

// info 线程是否有暂存后台结果
export function hasDeferredAsyncResults(threadId: string): boolean {
  return (deferredResultsByThread.get(threadId)?.length ?? 0) > 0;
}

/**
 * 取走暂存的后台结果（下一条 prompt 合并消费；取走即清空，保证恰好一次）
 * @param threadId 线程 id
 * @returns 暂存结果（无则空数组）
 */
export function takeDeferredAsyncResults(threadId: string): BuiltAsyncResultMessage[] {
  const buffered = deferredResultsByThread.get(threadId);
  if (!buffered || buffered.length === 0) {
    deferredResultsByThread.delete(threadId);
    return [];
  }
  deferredResultsByThread.delete(threadId);
  return buffered;
}

/**
 * 送回暂存结果（注入/派发失败回滚，保证结果不丢）
 * @param threadId 线程 id
 * @param messages 待送回结果（放回队首保持原顺序）
 */
export function restoreDeferredAsyncResults(
  threadId: string,
  messages: readonly BuiltAsyncResultMessage[],
): void {
  if (messages.length === 0) {
    return;
  }
  const buffered = deferredResultsByThread.get(threadId) ?? [];
  deferredResultsByThread.set(threadId, [...messages, ...buffered]);
}

/**
 * 把暂存结果重新并入轮内产出队列（内置轮在 prepareStep 折入并落库）
 * @param threadId 线程 id
 * @returns 重新入队条数
 */
export function flushDeferredAsyncResultsToQueue(threadId: string): number {
  const buffered = takeDeferredAsyncResults(threadId);
  if (buffered.length === 0) {
    return 0;
  }
  const queue = getYieldQueue(threadId);
  for (const message of buffered) {
    queue.enqueue<AsyncResultEntry>(ASYNC_RESULT_KIND, {
      jobId: message.jobs[0]?.jobId ?? '',
      threadId,
      type: message.jobs[0]?.type ?? 'bash',
      ...(message.jobs[0]?.label ? { label: message.jobs[0].label } : {}),
      status: message.jobs[0]?.status ?? 'completed',
      startTime: message.jobs[0]?.startTime ?? Date.now(),
      result: message.text,
      ...(message.modelId ? { modelId: message.modelId } : {}),
      epoch: getAsyncDeliveryEpoch(threadId),
      ...(message.epochExempt === true ? { epochExempt: true } : {}),
      deferred: true,
    });
  }
  return buffered.length;
}

/** 测试重置：清空装配、管理器、队列与暂存状态 */
export function resetIdeAsyncJobsForTest(): void {
  void manager?.dispose();
  manager = null;
  wiring = null;
  followUpQueue.clear();
  pumpBusy.clear();
  yieldQueueByThread.clear();
  asyncDeliveryEpochByThread.clear();
  autonomousDeferredThreads.clear();
  deferredResultsByThread.clear();
  steerControllersByThread.clear();
  followUpSequence = 0;
}

/** 阈值环境变量（部署级覆盖；非法/非正值回落默认） */
export const AUTO_BACKGROUND_THRESHOLD_ENV = 'YUAN_AUTO_BACKGROUND_THRESHOLD_MS';

/** 读取自动转后台阈值（毫秒）：env 覆盖 > 默认 60s */
export function getAutoBackgroundThresholdMs(): number {
  const raw = process.env[AUTO_BACKGROUND_THRESHOLD_ENV];
  const parsed = raw ? Number(raw) : NaN;
  if (Number.isFinite(parsed) && parsed > 0) {
    return parsed;
  }
  return DEFAULT_AUTO_BACKGROUND_THRESHOLD_MS;
}

/**
 * 后台化 notice 文案（steer 前缀区分触发原因）。
 * 常驻服务（dev server / watcher）不会自行结束，文案改为明确「不要等它」，
 * 否则模型会误以为「完成时自动投递」而持续等待一个永不结束的任务。
 * @param jobId 后台任务 id
 * @param steer 是否因用户新消息提前转后台
 * @param persistent 是否为常驻服务形态
 * @param hasDeadline 命令是否存在截止时间（转后台后仍受其约束）
 */
export function formatIdeBackgroundNotice(
  jobId: string,
  steer: boolean,
  persistent = false,
  hasDeadline = true,
): string {
  const reason = steer ? 'Backgrounded early due to a new user message.\n' : '';
  const body = persistent
    ? '(this looks like a long-running service (dev server / watcher): it will NOT exit on its own, ' +
      'so there is no result to wait for — do not poll or re-run it. Stop it when it is no longer needed, ' +
      'or the user can stop it from the composer. Use job_status only if you need its current output.)'
    : hasDeadline
      ? '(still running; the full result will be delivered automatically as a new message when it finishes — ' +
        'do not re-run it. Check status with job_status if needed.)'
      : '(still running without timeout; the full result will be delivered automatically as a new message when it finishes — ' +
        'do not re-run it. Check status with job_status if needed.)';
  return `${reason}[command backgrounded: id=${jobId}]\n${body}`;
}

/** 任务行单条渲染（job_status 工具输出格式；状态行 + 结果尾部裁剪） */
export function formatIdeJobRow(
  job: {
    id: string;
    status: IdeAsyncJob['status'];
    startTime: number;
    label: string;
    resultText?: string;
    errorText?: string;
  },
  maxResultChars = 2000,
): string {
  const head = `[${job.id}] ${job.status} — ${job.label}`;
  const tail =
    job.status === 'completed'
      ? (job.resultText ?? '')
      : job.status === 'failed'
        ? (job.errorText ?? '')
        : '';
  const limit = Math.max(0, Math.floor(maxResultChars));
  const trimmed =
    limit > 0 && tail.length > limit
      ? `${tail.slice(0, limit)}\n…(truncated; ${tail.length} chars total)`
      : tail;
  return trimmed ? `${head}\n${trimmed}` : head;
}

/** 获取管理器单例；未装配 wiring 时返回 null（调用方回退前台直跑） */
export function getIdeAsyncJobManager(): IdeAsyncJobManagerCore | null {
  if (!wiring) {
    return null;
  }
  if (!manager) {
    manager = new IdeAsyncJobManagerCore({
      ...(wiring.journal ? { journal: wiring.journal } : {}),
      ...(wiring.journalHeartbeatMs ? { heartbeatMs: wiring.journalHeartbeatMs } : {}),
      onSettle: (info) => {
        wiring?.onJobSettled?.(info);
      },
      onJobsChanged: (changes) => {
        wiring?.onJobsChanged?.(changes);
      },
      onDeliver: async (info, text) => {
        // info 结果入轮内产出队列（带回执）：流式进行中折入当前轮、空闲时兜底唤起后续轮；
        // info 条目失效/被抑制/线程清空时按「投递完成」处理，避免管理器对已丢弃条目反复重试
        // info 代次快照：入队时刻记录所属对话代次（对话边界操作推进代次后旧回执判失效）
        const epoch = getAsyncDeliveryEpoch(info.threadId);
        const entry: AsyncResultEntry = {
          jobId: info.jobId,
          threadId: info.threadId,
          type: info.type,
          ...(info.label ? { label: info.label } : {}),
          status: info.status,
          startTime: info.startTime,
          result: text,
          ...(info.modelId ? { modelId: info.modelId } : {}),
          epoch,
        };
        // info 外部宿主线程且无在途客户端 prompt：暂存到下一轮，不自动开隐形轮
        if (isAutonomousTurnDeferred(info.threadId) && !hasClientPromptInFlight(info.threadId)) {
          const message = buildAsyncResultBatchMessage([entry]);
          if (message) {
            const buffered = deferredResultsByThread.get(info.threadId) ?? [];
            buffered.push(message);
            deferredResultsByThread.set(info.threadId, buffered);
          }
          return;
        }
        try {
          await getYieldQueue(info.threadId).enqueueWithReceipt<AsyncResultEntry>(
            ASYNC_RESULT_KIND,
            entry,
          );
        } catch {
          /* info 已失效条目：结果仍可经 job_status 查回，投递语义视为完成 */
        }
      },
    });
  }
  return manager;
}

/**
 * 判定线程是否仍存在（常驻服务完成通知的投递前提）。
 * 缺省视为存在（宿主未装配判据时按可投递处理）。
 * @param threadId 线程标识
 * @returns 是否存在
 */
export function isIdeThreadKnown(threadId: string): boolean {
  return wiring?.isThreadKnown?.(threadId) ?? true;
}

/**
 * 投递常驻服务完成通知（复用既有系统事件投递通道）。
 *
 * 与后台任务结果同一条通道（系统事件身份 + 轮内产出队列），差异只有两点：
 * - 豁免对话代次守卫（服务跨对话边界存活，其结束与哪一轮对话无关）；
 * - 来源线程已删除时直接丢弃（无处可投）。
 *
 * @param entry 投递条目
 * @returns 是否已入队
 */
export async function enqueueServiceCompletion(
  entry: Omit<AsyncResultEntry, 'epoch' | 'epochExempt'>,
): Promise<boolean> {
  const threadId = entry.threadId;
  try {
    // info 不等回执：完成通知是「到点即投」，投递结果由队列的抽干环节判定
    getYieldQueue(threadId).enqueue<AsyncResultEntry>(ASYNC_RESULT_KIND, {
      ...entry,
      epoch: getAsyncDeliveryEpoch(threadId),
      epochExempt: true,
    });
    return true;
  } catch {
    // info 已失效条目（线程已删除等）：通知丢弃
    return false;
  }
}

/** 读取线程当前异步投递代次（缺省 0） */
export function getAsyncDeliveryEpoch(threadId: string): number {
  return asyncDeliveryEpochByThread.get(threadId) ?? 0;
}

/** 子代理完成通知投递入参 */
export interface SubagentCompletionDelivery {
  /** 归属线程（投递路由键） */
  threadId: string;
  /** 子任务 id（去重键与卡片锚点） */
  taskId: string;
  /** 任务标签（展示摘要） */
  label: string;
  /** 终态（完成/失败） */
  status: 'completed' | 'failed';
  /** 结果正文 */
  result: string;
  /** 任务开始时间（卡片展示） */
  startTime: number;
}

/**
 * 投递子代理完成通知：父线程忙时排队（下一 step 折入），空闲时按后续轮唤起。
 * 任务级去重由调用方完成（completionDelivered 随快照持久化）。
 *
 * @param entry 完成通知
 * @returns 是否入队成功
 */
export function enqueueSubagentCompletionDelivery(
  entry: SubagentCompletionDelivery,
): boolean {
  try {
    getYieldQueue(entry.threadId).enqueue<AsyncResultEntry>(ASYNC_RESULT_KIND, {
      jobId: entry.taskId,
      threadId: entry.threadId,
      type: 'task',
      label: entry.label,
      status: entry.status,
      startTime: entry.startTime,
      result: entry.result,
      epoch: getAsyncDeliveryEpoch(entry.threadId),
    });
    return true;
  } catch {
    // info 线程已删除/队列失效：完成通知丢弃（任务快照仍保留终态标记）
    return false;
  }
}

/**
 * 推进线程的异步投递代次（对话边界操作）。
 * 代次推进即宣判「这段对话已被替换」：旧代次入队的回执在抽干时判失效，
 * 旧代次的待派发条目在派发前被丢弃。代次是权威判据；回收动作
 * （清队列 / 筛待派发 / 杀任务）由 {@link resetAsyncDeliveryForThread} 补做。
 * 返回推进后的代次。
 */
export function bumpAsyncDeliveryEpoch(threadId: string): number {
  const next = getAsyncDeliveryEpoch(threadId) + 1;
  asyncDeliveryEpochByThread.set(threadId, next);
  return next;
}

/**
 * 取（或懒创建）线程的轮内产出队列：
 * 流式判定 / 空闲兜底注入 / 空闲调度全部在本层装配，队列内核保持纯逻辑可单测。
 */
function getYieldQueue(threadId: string): YieldQueue<BuiltAsyncMessage> {
  const existing = yieldQueueByThread.get(threadId);
  if (existing) {
    return existing;
  }
  const queue = new YieldQueue<BuiltAsyncMessage>({
    // info 流式判定：线程有运行中对话轮即视为流式（入队时不排空闲兜底，改由轮内抽干消费）
    isStreaming: () => wiring?.isThreadRunning(threadId) ?? false,
    // info 空闲兜底出口：线程空闲时按既有后续轮派发机制开新轮（结果不丢）
    injectIdle: async (items) => {
      // info 用户中止闸门 / 外部宿主线程：自主开轮一律暂停——结果转暂存（下一条用户消息开轮时并入），
      // info 通知类丢弃，绝不在用户点停止后再把会话唤起
      if (isAutonomousTurnDeferred(threadId)) {
        for (const item of items) {
          if (item.message.kind === ASYNC_RESULT_KIND) {
            bufferDeferredResult(threadId, item.message);
          }
        }
        return;
      }
      for (const item of items) {
        if (item.message.kind === ASYNC_NOTIFY_KIND) {
          const notify = item.message;
          await enqueueFollowUpAndWaitIdle({
            kind: 'async_notify',
            threadId,
            text: notify.text,
            notice: notify.notice,
            ...(notify.epoch !== undefined ? { epoch: notify.epoch } : {}),
            ...(notify.epochExempt ? { epochExempt: true } : {}),
          });
          continue;
        }
        const message = item.message;
        const head = message.jobs[0];
        await enqueueFollowUpAndWaitIdle({
          kind: 'async_result',
          threadId,
          text: message.text,
          // info 代次透传：派发前二次校验（代次变更即丢弃不开轮）
          ...(message.epoch !== undefined ? { epoch: message.epoch } : {}),
          // info 代次豁免透传：常驻服务完成通知不受对话代次约束
          ...(message.epochExempt ? { epochExempt: true } : {}),
          // info 信封透传：落库 meta 供渲染层从正文剥离
          notice: message.notice,
          ...(head
            ? {
                job: {
                  id: head.jobId,
                  type: head.type,
                  status: head.status,
                  startTime: head.startTime,
                  label: head.label ?? '',
                },
              }
            : {}),
          ...(message.modelId ? { modelId: message.modelId } : {}),
        });
      }
    },
    // info 空闲调度：下一拍执行，执行前由队列内核二次确认仍空闲
    scheduleIdleFlush: (run) => {
      setTimeout(() => {
        void run();
      }, 0);
    },
  });
  // info async-result 分派器：多条结果批量合并；
  // info 判失效两类：所属对话代次已变更（重写/中止/线程删除）、投递已被抑制（已消费/盯住）
  queue.register<AsyncResultEntry>(ASYNC_RESULT_KIND, {
    isStale: (entry) =>
      (entry.epochExempt !== true && entry.epoch !== getAsyncDeliveryEpoch(threadId)) ||
      // info 暂存合并条目在暂存时已结算回执，不再按管理器抑制状态判失效
      (entry.deferred !== true && (manager?.isDeliverySuppressed(entry.jobId) ?? false)),
    build: (survivors) => buildAsyncResultBatchMessage(survivors),
  });
  // info async-notify 分派器：同一来源多批合并为一段；代次变更即判失效
  queue.register<AsyncNotifyEntry>(ASYNC_NOTIFY_KIND, {
    isStale: (entry) =>
      entry.epochExempt !== true && entry.epoch !== getAsyncDeliveryEpoch(threadId),
    build: (survivors) => buildAsyncNotifyBatchMessage(survivors),
  });
  yieldQueueByThread.set(threadId, queue);
  return queue;
}

/**
 * 抽干线程待折入的后台结果（主轮 prepareStep 步边界 / 停止边界共用）：
 * 惰性构建批量消息并即时确认投递回执（抽干即视为结果即将进入会话，
 * 调用方必须立即注入模型上下文并落库）；无待投递时返回空数组，零副作用。
 */
export function takeAsyncResultFollowUps(
  threadId: string,
): BuiltAsyncResultMessage[] {
  const queue = yieldQueueByThread.get(threadId);
  if (!queue) {
    return [];
  }
  const built: BuiltAsyncResultMessage[] = [];
  for (const thunk of queue.drainLazy(ASYNC_RESULT_KIND)) {
    const message = thunk();
    if (message && message.kind === ASYNC_RESULT_KIND) {
      // info 立即确认回执：抽干后必然注入并落库，避免投递队列因回执未结算而滞留
      (message as AsideSettlement)[ASIDE_COMMIT]?.();
      built.push(message);
    }
  }
  return built;
}

/** 查询线程是否有待折入的后台结果（停止边界判定 / 终态语义数据源） */
export function hasPendingAsyncResult(threadId: string): boolean {
  const queue = yieldQueueByThread.get(threadId);
  if (!queue) {
    return false;
  }
  return queue.hasDeliverable(ASYNC_RESULT_KIND);
}

/**
 * 投递一条异步通知（notify 命中批次）。
 * 走与后台结果相同的产出队列：流式进行中折入当前轮，空闲时兜底唤起后续轮。
 * @param entry 通知批次
 * @returns 是否入队成功（线程已删除等失效场景返回 false）
 */
export function enqueueAsyncNotify(entry: AsyncNotifyEntry): boolean {
  try {
    getYieldQueue(entry.threadId).enqueue<AsyncNotifyEntry>(ASYNC_NOTIFY_KIND, {
      ...entry,
      epoch: getAsyncDeliveryEpoch(entry.threadId),
    });
    return true;
  } catch {
    // info 线程已删除 / 队列失效：通知丢弃（进程输出仍可经 proc:// 读回）
    return false;
  }
}

/**
 * 抽干线程待折入的异步通知。
 * 与后台结果同一套惰性构建 + 即时回执语义。
 * @param threadId 线程 id
 * @returns 批量通知消息
 */
export function takeAsyncNotifyFollowUps(
  threadId: string,
): BuiltAsyncNotifyMessage[] {
  const queue = yieldQueueByThread.get(threadId);
  if (!queue) {
    return [];
  }
  const built: BuiltAsyncNotifyMessage[] = [];
  for (const thunk of queue.drainLazy(ASYNC_NOTIFY_KIND)) {
    const message = thunk();
    if (message && message.kind === ASYNC_NOTIFY_KIND) {
      (message as AsideSettlement)[ASIDE_COMMIT]?.();
      built.push(message);
    }
  }
  return built;
}

/** 查询线程是否有待投递的异步通知 */
export function hasPendingAsyncNotify(threadId: string): boolean {
  const queue = yieldQueueByThread.get(threadId);
  if (!queue) {
    return false;
  }
  return queue.hasDeliverable(ASYNC_NOTIFY_KIND);
}

/** 轮次收尾补排空闲兜底：线程转为空闲后，滞留条目经兜底唤起后续轮，防结果滞留 */
export function requestAsyncResultIdleFlush(threadId: string): void {
  yieldQueueByThread.get(threadId)?.requestIdleFlush();
}

/**
 * 后台结果轮内消费的落库出口（消费侧 fire-and-forget 调用）：
 * 写历史 + 推事件，不开新轮——保证轮内注入的结果消息在会话历史中自洽。未装配钩子时 no-op。
 */
export function persistAsyncResultConsumedEntry(
  threadId: string,
  message: BuiltAsyncResultMessage,
): void {
  wiring?.persistAsyncResultConsumed?.(threadId, message);
}

/** 异步通知轮内消费的落库出口（写历史 + 推事件，不开新轮；未装配钩子时 no-op） */
export function persistAsyncNotifyConsumedEntry(
  threadId: string,
  message: BuiltAsyncNotifyMessage,
): void {
  wiring?.persistAsyncNotifyConsumed?.(threadId, message);
}

/**
 * 领取线程的 steer 信号（每次 run_command 前台等待独立领取；
 * fireSteer 一次性中止该线程全部在等信号，单消息唤醒全部 waiter）。
 */
export function acquireSteerSignal(threadId: string): AbortSignal {
  const controller = new AbortController();
  let set = steerControllersByThread.get(threadId);
  if (!set) {
    set = new Set();
    steerControllersByThread.set(threadId, set);
  }
  set.add(controller);
  steerControllerBySignal.set(controller.signal, controller);
  // info 信号终止时自动注销（防长会话表泄漏；fireSteer/release/dispose 均触发 abort）
  controller.signal.addEventListener(
    'abort',
    () => {
      set?.delete(controller);
      steerControllerBySignal.delete(controller.signal);
      if (set && set.size === 0) {
        steerControllersByThread.delete(threadId);
      }
    },
    { once: true },
  );
  return controller.signal;
}

/**
 * 主动释放一次前台等待的 steer 信号（等待正常结束/超时后调用）。
 * 只终止该等待自己的控制器，不影响同一线程其他 waiter。
 * @param signal acquireSteerSignal 返回的信号（缺省 no-op）
 */
export function releaseSteerSignal(signal: AbortSignal | undefined): void {
  if (!signal || signal.aborted) {
    return;
  }
  const controller = steerControllerBySignal.get(signal);
  if (controller) {
    controller.abort();
  }
  steerControllerBySignal.delete(signal);
}

/** 触发线程 steer：中止全部在等前台等待并返回是否确有等待者 */
export function fireSteer(threadId: string): boolean {
  const set = steerControllersByThread.get(threadId);
  if (!set || set.size === 0) {
    return false;
  }
  const controllers = [...set];
  for (const c of controllers) {
    c.abort();
  }
  steerControllersByThread.delete(threadId);
  return true;
}

/**
 * 原子取出线程 followUp 队列中的第一条 steer 条目（live steering 轮内提前消费）：
 * 运行中轮的工具竞速/prepareStep 命中时调用，取走后空闲泵自然跳过该条目；
 * 泵侧以「dispatch 前队首重校验」防双消费。无 steer 条目返回 null。
 */
export function takeSteerFollowUp(threadId: string): IdeFollowUpEntry | null {
  // info 暂停期保持排队：出队动作被显式门控（不再依赖「驻留点恰好在前」的隐式顺序）
  if (shouldDeferSteerDelivery(agentPauseGate.paused)) {
    return null;
  }
  const queue = followUpQueue.get(threadId);
  if (!queue || queue.length === 0) {
    return null;
  }
  // info 恢复后按入队序号投递：显式排序原语替代对数组插入序的隐式依赖
  const steerEntries = queue.filter(
    (entry): entry is IdeFollowUpEntry & { sequence: number } =>
      entry.kind === 'steer' && entry.sequence !== undefined,
  );
  const pending = selectPendingSteerDeliveries(steerEntries, new Set<number>());
  const next = pending[0];
  if (!next) {
    return null;
  }
  const index = queue.indexOf(next);
  if (index < 0) {
    return null;
  }
  const [entry] = queue.splice(index, 1);
  if (queue.length === 0) {
    followUpQueue.delete(threadId);
  }
  return entry ?? null;
}

/**
 * live steering 轮内消费的落库出口（消费侧 fire-and-forget 调用）：
 * 写历史 + 推事件，不开新轮——保证轮内消费的 steer 消息在会话历史中自洽
 * （工具结果标记引用了「随后的 steering 消息」，历史缺条会不自洽）。未装配钩子时 no-op。
 */
export function persistSteerConsumedEntry(
  threadId: string,
  text: string,
  dshRequestId?: string,
  parts?: unknown[],
): void {
  wiring?.persistSteerConsumed?.(threadId, text, dshRequestId, parts);
}

/**
 * 入队后续轮并等待线程空闲后派发（投递 sink 与 steer 续跑共用）。
 * Promise 在「成功派发」时 resolve；线程忙时轮询等待（管理器退避重试兜底）。
 */
export async function enqueueFollowUpAndWaitIdle(
  entry: IdeFollowUpEntry,
): Promise<void> {
  const queue = followUpQueue.get(entry.threadId) ?? [];
  // info 分配单调入队序号：恢复后 FIFO 排序不再依赖数组 push 顺序
  const sequenced: IdeFollowUpEntry =
    entry.sequence === undefined ? { ...entry, sequence: followUpSequence++ } : entry;
  queue.push(sequenced);
  followUpQueue.set(entry.threadId, queue);
  await pumpFollowUps(entry.threadId);
}

/**
 * 精确移除线程待派发队列中的指定条目：
 * 队列在 await 期间可能被重写（对话边界操作就地 splice 掉 async_result），
 * 盲 shift 会误删此刻的队首——那可能是一条 steer（用户消息），导致用户输入静默丢失。
 * 原地按引用移除：找不到则不动（条目可能已被别的通路消费）。
 */
function removeFollowUpEntry(threadId: string, entry: IdeFollowUpEntry): void {
  const queue = followUpQueue.get(threadId);
  if (!queue) {
    return;
  }
  const index = queue.indexOf(entry);
  if (index >= 0) {
    queue.splice(index, 1);
  }
  if (queue.length === 0) {
    followUpQueue.delete(threadId);
  }
}

/**
 * 判定待派发条目是否属于作废的对话（对话代次已推进）。
 * 常驻服务完成通知豁免该判定：服务跨对话边界存活，其结束与哪一轮对话无关。
 * @param threadId 归属线程
 * @param entry 待派发条目
 * @returns 是否作废
 */
function isStaleFollowUpEntry(threadId: string, entry: IdeFollowUpEntry): boolean {
  // info steer 是用户消息，不参与对话代次校验
  if (entry.kind === 'steer') {
    return false;
  }
  if (entry.epochExempt === true) {
    return false;
  }
  return entry.epoch !== undefined && entry.epoch !== getAsyncDeliveryEpoch(threadId);
}

/**
 * 中止闸门（或外部宿主）期间拦截自主续跑条目：结果转暂存、通知丢弃并出队。
 * steer 是用户消息，永不被闸门拦截。
 * @param threadId 线程 id
 * @param entry 队首条目
 * @returns 是否已拦截并出队
 */
function holdAutonomousFollowUp(threadId: string, entry: IdeFollowUpEntry): boolean {
  if (entry.kind === 'steer' || !isAutonomousTurnDeferred(threadId)) {
    return false;
  }
  deferFollowUpEntry(threadId, entry);
  removeFollowUpEntry(threadId, entry);
  return true;
}

/** 派发泵：单消费者串行派发；等线程空闲（300ms 轮询）→ 派发 → 下一轮 */
async function pumpFollowUps(threadId: string): Promise<void> {
  if (pumpBusy.has(threadId)) {
    // info 已有泵在跑：它会消费包括新条目在内的整个队列
    return;
  }
  pumpBusy.add(threadId);
  try {
    for (;;) {
      const queue = followUpQueue.get(threadId);
      const entry = queue?.[0];
      if (!entry) {
        followUpQueue.delete(threadId);
        return;
      }
      // info 抑制感知：async_result 条目的任务已被消费/确认/盯住时直接出队跳过，
      // info 不进入等待/派发（被抑制的投递不可能再唤醒会话）
      if (
        entry.kind === 'async_result' &&
        entry.job &&
        manager?.isDeliverySuppressed(entry.job.id)
      ) {
        removeFollowUpEntry(threadId, entry);
        continue;
      }
      // info 代次校验（等待空闲前）：投递所属对话代次已变更（重写/中止/线程删除）→ 丢弃该条目，
      // info 旧对话的回执不得再开新轮（防旧 job 回执影响新对话的模型输出）
      if (isStaleFollowUpEntry(threadId, entry)) {
        removeFollowUpEntry(threadId, entry);
        continue;
      }
      // info 中止闸门/外部宿主：自主条目不开轮（结果转暂存），不进入等待
      if (holdAutonomousFollowUp(threadId, entry)) {
        continue;
      }
      // info 等线程空闲：投递/steer 与运行中轮次互斥，防双轮写库交错
      while (wiring?.isThreadRunning(threadId)) {
        await new Promise((r) => setTimeout(r, 300));
      }
      if (!wiring) {
        return;
      }
      // info 代次二次校验（等待空闲后）：等待期间可能发生对话边界操作（重写/中止/线程删除），
      // info 该投递属于已被作废的对话，丢弃不开新轮
      if (isStaleFollowUpEntry(threadId, entry)) {
        removeFollowUpEntry(threadId, entry);
        continue;
      }
      // info 等待期间用户可能已点停止：二次过闸（结果转暂存），绝不越过用户中止开轮
      if (holdAutonomousFollowUp(threadId, entry)) {
        continue;
      }
      // info live steering 提前消费防护：等待空闲期间队首可能已被运行中轮取走，
      // 队首不再是本条目即放弃旧引用回到循环重读（防轮内/泵双消费同一条 steer）
      if (followUpQueue.get(threadId)?.[0] !== entry) {
        continue;
      }
      try {
        await wiring.dispatchFollowUp(entry);
        // info 精确移除本条目：等待/派发期间队列可能被重写（reset 原地 splice），
        // info 盲 shift 会误删队首的 steer（用户消息）导致静默丢失
        removeFollowUpEntry(threadId, entry);
      } catch {
        // info 派发失败（线程被删等）：退避后重试，由管理器死信上限兜底
        await new Promise((r) => setTimeout(r, 1000));
      }
    }
  } finally {
    pumpBusy.delete(threadId);
  }
}

/** 查询线程是否有运行中后台任务（出队齐活判定阻塞源；未装配时视为无） */
export function hasRunningAsyncJobsForThread(threadId: string): boolean {
  return manager?.hasRunningJobsForThread(threadId) ?? false;
}

/** 查询线程是否有待派发后续轮（含 steer / 待折入的后台结果）或在途派发泵（出队齐活判定阻塞源） */
export function hasPendingFollowUps(threadId: string): boolean {
  return (
    (followUpQueue.get(threadId)?.length ?? 0) > 0 ||
    pumpBusy.has(threadId) ||
    hasPendingAsyncResult(threadId) ||
    hasPendingAsyncNotify(threadId)
  );
}

/** 丢弃线程待派发条目（线程删除联动；防删除后幽灵轮次）+ 收敛管理器侧待投递 */
export function dropFollowUpsForThread(threadId: string): void {
  followUpQueue.delete(threadId);
  deferredResultsByThread.delete(threadId);
  autonomousDeferredThreads.delete(threadId);
  yieldQueueByThread.get(threadId)?.clear();
  yieldQueueByThread.delete(threadId);
  asyncDeliveryEpochByThread.delete(threadId);
  manager?.dropDeliveriesForThread(threadId);
}

/**
 * 对话边界操作：作废该线程的异步投递代次（用户重写 / 主对话中止 / 线程删除）。
 * 旧代次的后台任务与回执一律不再进入模型上下文：
 *  - 代次 +1 → 旧代次入队的回执在抽干时判失效（即便任务 id 被复用、抑制标记被清除也不误投递）
 *  - 清空轮内产出队列 → 尚未折入当前轮的回执丢弃
 *  - 移除待派发后续轮 → 已排队但尚未派发的回执丢弃
 *  - 取消运行中任务 + 丢弃管理器待投递 → 旧工作不再产出回执
 * 返回被取消的运行中任务数。
 */
export function resetAsyncDeliveryForThread(threadId: string, reason: string): number {
  bumpAsyncDeliveryEpoch(threadId);
  // info 暂存结果随对话边界作废
  deferredResultsByThread.delete(threadId);
  // info 轮内产出队列丢弃（后台结果与异步通知一并作废，保留队列实例与分派器注册）
  yieldQueueByThread.get(threadId)?.clear(ASYNC_RESULT_KIND);
  yieldQueueByThread.get(threadId)?.clear(ASYNC_NOTIFY_KIND);
  // info 待派发后续轮原地过滤：系统投递（结果/通知/停滞提醒）丢弃、steer 保留
  const queue = followUpQueue.get(threadId);
  if (queue) {
    for (let i = queue.length - 1; i >= 0; i -= 1) {
      if (queue[i].kind !== 'steer') {
        queue.splice(i, 1);
      }
    }
    if (queue.length === 0) {
      followUpQueue.delete(threadId);
    }
  }
  // info 取消运行中任务（重写即作废旧对话的工作）+ 丢弃管理器待投递并永久抑制后续投递
  const cancelled = manager?.cancelAllForThread(threadId, reason) ?? 0;
  // info owner 级 settle 屏障：不阻塞同步重置；3 秒未结算则由 completion 继续等待真实收尾
  void manager?.cancelAndReapOwnerJobs(threadId, Date.now() + 3_000).catch(() => undefined);
  manager?.dropDeliveriesForThread(threadId);
  return cancelled;
}
