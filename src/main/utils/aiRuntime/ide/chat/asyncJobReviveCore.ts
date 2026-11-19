/**
 * asyncJobReviveCore — 后台任务持久化与复活判定纯核心
 *
 * 进程重启后，持久化的后台任务按复活策略处理：
 * - resume（续跑）：心跳未超时的任务恢复执行，心跳超时的任务判定失活并废弃；
 * - discard（废弃）：全部任务一律废弃，不做续跑。
 * 槽位以任务 id 为键统一跟踪，重复占用与空槽（槽位已声明但主体缺失）都会被检出，
 * 避免重启后残留槽位泄漏。
 */

/** 后台任务持久化形态 */
export interface PersistedJob {
  /** 任务 id */
  id: string;
  /** 任务类型 */
  kind: string;
  /** 所属线程 */
  threadId: string;
  /** 创建时间 */
  createdAt: number;
  /** 最近一次心跳 */
  lastHeartbeatAt: number;
  /** 记录状态（缺省按运行中处理） */
  status?: 'running' | 'completed' | 'failed' | 'cancelled';
  /** 结果是否已投递或已被前台消费（已投递不重复恢复） */
  delivered?: boolean;
  /** 记录来源（worker 记录由登记表恢复，不在此复活） */
  origin?: 'main' | 'worker';
  /** 载荷（可序列化） */
  payload?: unknown;
}

/** 复活策略 */
export type RevivePolicy = 'resume' | 'discard';

/** 复活结论 */
export interface ReviveResult {
  /** 恢复执行的任务 */
  resumed: PersistedJob[];
  /** 已结算但结果未投递、需补投一次的任务 */
  undelivered: PersistedJob[];
  /** 按策略废弃的任务 */
  discarded: PersistedJob[];
  /** 判定说明（逐条） */
  notes: string[];
  /** 泄漏的槽位（应为空） */
  leakedSlots: string[];
}

/** 复活判定可选参数 */
export interface ReviveOptions {
  /** 复活策略（缺省 resume） */
  policy?: RevivePolicy;
  /** 心跳超时（毫秒），超过视为失活 */
  heartbeatTimeoutMs?: number;
  /** 当前时间（缺省取系统时间） */
  now?: number;
}

/** 默认心跳超时阈值（毫秒）：静默超过该时长视为失活 */
const DEFAULT_HEARTBEAT_TIMEOUT_MS = 60_000;

/** 任务描述（用于说明文案） */
function describeJob(job: PersistedJob): string {
  return `${job.kind}#${job.id}`;
}

/**
 * 跟踪任务槽位占用：以任务 id 为槽位键，检出重复占用与空槽两类问题。
 * @param jobs 持久化任务列表
 */
export function trackJobSlots(jobs: readonly PersistedJob[]): {
  /** 当前被占用的槽位键 */
  slots: string[];
  /** 泄漏的槽位说明 */
  leakedSlots: string[];
} {
  const slots: string[] = [];
  const leakedSlots: string[] = [];
  const seen = new Map<string, number>();
  jobs.forEach((job, index) => {
    const key = (job.id ?? '').trim();
    // 槽位已声明但缺少任务 id：主体缺失，记为空槽
    if (!key) {
      leakedSlots.push(`空槽：第 ${index + 1} 条任务记录缺少任务 id，槽位已声明但主体缺失`);
      return;
    }
    const previous = seen.get(key);
    // 同一槽位被重复占用
    if (previous !== undefined) {
      leakedSlots.push(
        `重复占用：任务 ${key} 在第 ${previous + 1} 与第 ${index + 1} 条记录重复占用同一槽位`,
      );
      return;
    }
    seen.set(key, index);
    slots.push(key);
  });
  return { slots, leakedSlots };
}

/**
 * 判定持久化后台任务的复活结论。
 * @param jobs 持久化任务列表
 * @param options 复活策略、心跳超时阈值与当前时间
 */
export function resolveReviveJobs(
  jobs: readonly PersistedJob[],
  options?: ReviveOptions,
): ReviveResult {
  const policy = options?.policy ?? 'resume';
  const timeoutRaw = options?.heartbeatTimeoutMs ?? DEFAULT_HEARTBEAT_TIMEOUT_MS;
  const heartbeatTimeoutMs = timeoutRaw > 0 ? timeoutRaw : 0;
  const now = options?.now ?? Date.now();
  const resumed: PersistedJob[] = [];
  const undelivered: PersistedJob[] = [];
  const discarded: PersistedJob[] = [];
  const notes: string[] = [];
  for (const job of jobs) {
    // worker 记录由 worker 登记表按只读快照恢复，不进入主进程复活通道
    if (job.origin === 'worker') {
      discarded.push(job);
      notes.push(`任务 ${describeJob(job)} 来自 worker 登记表，由登记表恢复，不在主进程续跑。`);
      continue;
    }
    // 废弃策略：一律丢弃，明确写明策略来源
    if (policy === 'discard') {
      discarded.push(job);
      notes.push(`任务 ${describeJob(job)} 按废弃策略丢弃（策略=discard），不再续跑。`);
      continue;
    }
    // 已投递结果不再恢复，避免重启后重复推送
    if (job.delivered === true) {
      discarded.push(job);
      notes.push(`任务 ${describeJob(job)} 结果已投递，不再重复恢复。`);
      continue;
    }
    // 已结算但结果未投递：只补投一次回执，不重跑任务体（避免重复副作用）
    if (job.status === 'completed' || job.status === 'failed') {
      undelivered.push(job);
      notes.push(
        `任务 ${describeJob(job)} 已结算（状态=${job.status}）但结果未投递，补投一次回执，不重跑任务体。`,
      );
      continue;
    }
    // 取消任务不产生结果投递，重启后不做任何恢复
    if (job.status === 'cancelled') {
      discarded.push(job);
      notes.push(`任务 ${describeJob(job)} 已取消，无结果可补投，不再恢复。`);
      continue;
    }
    const silenceMs = now - job.lastHeartbeatAt;
    // 心跳超时：判定失活并废弃，不做续跑
    if (silenceMs > heartbeatTimeoutMs) {
      discarded.push(job);
      notes.push(
        `任务 ${describeJob(job)} 心跳超时（静默 ${silenceMs}ms，阈值 ${heartbeatTimeoutMs}ms），判定失活并废弃，不做续跑。`,
      );
      continue;
    }
    resumed.push(job);
    notes.push(
      `任务 ${describeJob(job)} 心跳正常（静默 ${silenceMs}ms，阈值 ${heartbeatTimeoutMs}ms），按续跑策略恢复执行。`,
    );
  }
  const { leakedSlots } = trackJobSlots(jobs);
  // 检出槽位异常时追加汇总说明，保证结论可解释
  if (leakedSlots.length > 0) {
    notes.push(`检出 ${leakedSlots.length} 处槽位异常：${leakedSlots.join('；')}，需人工清理以免槽位泄漏。`);
  }
  return { resumed, undelivered, discarded, notes, leakedSlots };
}
