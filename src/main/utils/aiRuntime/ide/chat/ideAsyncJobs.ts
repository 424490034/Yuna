/**
 * IDE 后台任务接线层：管理器单例 + steer 信号注册表 + 后续轮派发泵。
 * 依赖全部注入（线程运行态查询/落库派发/事件通知），本模块不做存储与窗口操作。
 */

import {
  IdeAsyncJobManagerCore,
  type IdeAsyncJob,
  type IdeAsyncJobDeliveryInfo,
} from './asyncJobManagerCore';
import { DEFAULT_AUTO_BACKGROUND_THRESHOLD_MS } from './asyncAutoBackground';
// info 投递通知文案目录化：目录缺失时回退内联 fallback
import { interpolatePromptVars, resolvePromptText } from '../prompts/builtinPromptCatalog';

/** 后续轮派发条目类型：async_result=后台任务结果投递；steer=等待期用户消息续跑 */
export type IdeFollowUpKind = 'async_result' | 'steer';

/** 后续轮派发条目（FIFO 顺序派发，等线程空闲后落库 + 开新轮） */
export interface IdeFollowUpEntry {
  kind: IdeFollowUpKind;
  threadId: string;
  /** 派发文本（投递=结果 notice；steer=用户消息原文） */
  text: string;
  /** async_result 附带的任务快照（aside 消息 meta 数据源） */
  job?: Pick<
    IdeAsyncJob,
    'id' | 'type' | 'status' | 'startTime' | 'label'
  >;
  /** 投递轮透传的模型 id（回落原轮模型，防漂移默认模型） */
  modelId?: string;
}

/** 宿主环境注入接口（chatRpc 初始化时装配） */
export interface IdeAsyncJobsWiring {
  /** 线程是否有运行中对话轮（投递等待空闲的判据） */
  isThreadRunning: (threadId: string) => boolean;
  /** 落库 aside/steer 消息并派发新轮；抛错视为本轮派发失败（重试） */
  dispatchFollowUp: (entry: IdeFollowUpEntry) => Promise<void>;
  /** live steering 轮内消费的落库（仅写历史 + 推事件，不开新轮；可选，未装配时消费侧跳过落库） */
  persistSteerConsumed?: (threadId: string, text: string) => void;
  /** 任务结算通知（渲染层 live 状态刷新事件；可选） */
  onJobSettled?: (info: IdeAsyncJobDeliveryInfo) => void;
}

/** 全局装配（未初始化时降级 no-op：任务不注册，前台直跑） */
let wiring: IdeAsyncJobsWiring | null = null;
/** 管理器单例（懒创建；依赖 wiring 的 sink 在派发时才触达） */
let manager: IdeAsyncJobManagerCore | null = null;

/** 每线程 steer 控制器表（同一轮多个前台等待共享一次 fire） */
const steerControllersByThread = new Map<string, Set<AbortController>>();
/** 每线程后续轮队列 */
const followUpQueue = new Map<string, IdeFollowUpEntry[]>();
/** 每线程派发泵占用标记（单消费者防重复派发） */
const pumpBusy = new Set<string>();

/** 装配宿主环境（chatRpc 模块加载时调用一次；重复调用以最后一次为准） */
export function initIdeAsyncJobs(next: IdeAsyncJobsWiring): void {
  wiring = next;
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

/** 后台化 notice 文案（steer 前缀区分触发原因） */
export function formatIdeBackgroundNotice(jobId: string, steer: boolean): string {
  const reason = steer ? 'Backgrounded early due to a new user message.\n' : '';
  return (
    `${reason}[command backgrounded: id=${jobId}]\n` +
    '(still running without timeout; the full result will be delivered automatically as a new message when it finishes — do not re-run it. Check status with job_status if needed.)'
  );
}

/** 任务行单条渲染（job_status 工具输出格式；状态行 + 结果尾部裁剪） */
export function formatIdeJobRow(job: {
  id: string;
  status: IdeAsyncJob['status'];
  startTime: number;
  label: string;
  resultText?: string;
  errorText?: string;
}): string {
  const head = `[${job.id}] ${job.status} — ${job.label}`;
  const tail =
    job.status === 'completed'
      ? (job.resultText ?? '')
      : job.status === 'failed'
        ? (job.errorText ?? '')
        : '';
  const trimmed = tail.length > 2000 ? `${tail.slice(0, 2000)}\n…(truncated)` : tail;
  return trimmed ? `${head}\n${trimmed}` : head;
}

/** 内联兜底投递框架（目录缺失/读取失败时使用） */
const DELIVERY_NOTICE_FALLBACK =
  '[async-result] Background job {{jobId}}{{labelPart}} has finished (status: {{status}}).\n' +
  'This is the final output of a command that was auto-backgrounded earlier —\n' +
  'it has already finished. Do NOT re-run the command and do NOT redo work it already completed.\n' +
  'Resume your work using the result below: summarize/verify/fix as needed,\n' +
  'or briefly acknowledge if no further action is required.';

/**
 * 后台任务结果投递文本框架（补齐投递消息的语义锚点）：
 * 投递消息若为裸命令输出，模型在新轮缺少上下文锚点，会把输出当新指令
 * 重新执行命令或重做已完成的工作（表现为「已结束的任务被重新触发」）；
 * 框架头显式声明来源与继续方式，模型据此只做收尾不再重跑
 */
export function formatIdeJobDelivery(
  info: IdeAsyncJobDeliveryInfo,
  text: string,
): string {
  const vars: Record<string, string> = {
    jobId: info.jobId,
    labelPart: info.label ? ` (${info.label})` : '',
    status: info.status,
  };
  const template = resolvePromptText(
    'agent.delivery.notice',
  )?.text ?? DELIVERY_NOTICE_FALLBACK;
  return `${interpolatePromptVars(template, vars)}\n\n${text}`;
}

/** 获取管理器单例；未装配 wiring 时返回 null（调用方回退前台直跑） */
export function getIdeAsyncJobManager(): IdeAsyncJobManagerCore | null {
  if (!wiring) {
    return null;
  }
  if (!manager) {
    manager = new IdeAsyncJobManagerCore({
      onSettle: (info) => {
        wiring?.onJobSettled?.(info);
      },
      onDeliver: async (info, text) => {
        await enqueueFollowUpAndWaitIdle({
          kind: 'async_result',
          threadId: info.threadId,
          text: formatIdeJobDelivery(info, text),
          job: {
            id: info.jobId,
            type: info.type,
            status: info.status,
            startTime: info.startTime,
            label: info.label,
          },
          ...(info.modelId ? { modelId: info.modelId } : {}),
        });
      },
    });
  }
  return manager;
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
  // info 信号终止时自动注销（防长会话表泄漏；fireSteer 与 dispose 均触发 abort）
  controller.signal.addEventListener(
    'abort',
    () => {
      set?.delete(controller);
      if (set && set.size === 0) {
        steerControllersByThread.delete(threadId);
      }
    },
    { once: true },
  );
  return controller.signal;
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
  const queue = followUpQueue.get(threadId);
  if (!queue || queue.length === 0) {
    return null;
  }
  const index = queue.findIndex((entry) => entry.kind === 'steer');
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
export function persistSteerConsumedEntry(threadId: string, text: string): void {
  wiring?.persistSteerConsumed?.(threadId, text);
}

/**
 * 入队后续轮并等待线程空闲后派发（投递 sink 与 steer 续跑共用）。
 * Promise 在「成功派发」时 resolve；线程忙时轮询等待（管理器退避重试兜底）。
 */
export async function enqueueFollowUpAndWaitIdle(
  entry: IdeFollowUpEntry,
): Promise<void> {
  const queue = followUpQueue.get(entry.threadId) ?? [];
  queue.push(entry);
  followUpQueue.set(entry.threadId, queue);
  await pumpFollowUps(entry.threadId);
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
        queue?.shift();
        continue;
      }
      // info 等线程空闲：投递/steer 与运行中轮次互斥，防双轮写库交错
      while (wiring?.isThreadRunning(threadId)) {
        await new Promise((r) => setTimeout(r, 300));
      }
      if (!wiring) {
        return;
      }
      // info live steering 提前消费防护：等待空闲期间队首可能已被运行中轮取走，
      // 队首不再是本条目即放弃旧引用回到循环重读（防轮内/泵双消费同一条 steer）
      if (followUpQueue.get(threadId)?.[0] !== entry) {
        continue;
      }
      try {
        await wiring.dispatchFollowUp(entry);
        queue?.shift();
      } catch {
        // info 派发失败（线程被删等）：退避后重试，由管理器死信上限兜底
        await new Promise((r) => setTimeout(r, 1000));
      }
    }
  } finally {
    pumpBusy.delete(threadId);
  }
}

/** 取消线程全部运行中任务（主对话中止/线程删除联动） */
export function cancelIdeAsyncJobsForThread(
  threadId: string,
  reason?: string,
): number {
  return manager?.cancelAllForThread(threadId, reason) ?? 0;
}

/** 查询线程是否有运行中后台任务（出队齐活判定阻塞源；未装配时视为无） */
export function hasRunningAsyncJobsForThread(threadId: string): boolean {
  return manager?.hasRunningJobsForThread(threadId) ?? false;
}

/** 查询线程是否有待派发后续轮（含 steer）或在途派发泵（出队齐活判定阻塞源） */
export function hasPendingFollowUps(threadId: string): boolean {
  return (followUpQueue.get(threadId)?.length ?? 0) > 0 || pumpBusy.has(threadId);
}

/** 丢弃线程待派发条目（线程删除联动；防删除后幽灵轮次）+ 收敛管理器侧待投递 */
export function dropFollowUpsForThread(threadId: string): void {
  followUpQueue.delete(threadId);
  manager?.dropDeliveriesForThread(threadId);
}

/** 丢弃线程待派发的 async_result 条目（主对话中止联动；保留 steer；任务行仍可经 job_status 查回） */
export function dropAsyncResultsForThread(threadId: string): void {
  const queue = followUpQueue.get(threadId);
  if (queue) {
    // info 原地过滤：保持与派发泵捕获的同一数组引用（替换数组会与泵的 shift 错位，导致残留条目重复派发）
    for (let i = queue.length - 1; i >= 0; i -= 1) {
      if (queue[i].kind === 'async_result') {
        queue.splice(i, 1);
      }
    }
    if (queue.length === 0) {
      followUpQueue.delete(threadId);
    }
  }
  manager?.dropDeliveriesForThread(threadId);
}
