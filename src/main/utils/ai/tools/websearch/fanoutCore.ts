/**
 * 检索扇出核心
 * 并发上限 + 软硬双截止的总预算调度，并按跨源共识合并去重
 */

// 扇出任务定义
export interface FanoutTask<T> {
  // 任务唯一标识（源与查询组合）
  id: string;
  // 执行函数（接收合流后的取消信号）
  run: (signal: AbortSignal) => Promise<T>;
}

// 扇出预算配置
export interface FanoutBudget {
  // 并发上限（至少 1）
  concurrency: number;
  // 软截止：到点且有成功结果即返回（毫秒）
  softDeadlineMs: number;
  // 硬截止：到点无论结果如何都返回（毫秒，不小于软截止）
  hardDeadlineMs: number;
}

// 扇出调度结果
export interface FanoutOutcome<T> {
  // 成功任务结果（保持任务注册顺序）
  successes: Array<{ id: string; value: T }>;
  // 失败任务记录
  failures: Array<{ id: string; message: string }>;
  // 返回时仍未完成的任务 ID
  stragglers: string[];
  // 是否因硬截止触发返回
  timedOut: boolean;
}

// 默认预算：6 并发、5 秒软截止、30 秒硬截止
export const DEFAULT_FANOUT_BUDGET: FanoutBudget = {
  concurrency: 6,
  softDeadlineMs: 5_000,
  hardDeadlineMs: 30_000,
};

/**
 * 按检索超时派生扇出预算：硬截止跟随用户配置，软截止不越过硬截止
 * @param timeoutMs 检索硬超时（毫秒，可选）
 * @returns 扇出预算
 */
export function resolveFanoutBudgetForTimeout(timeoutMs?: number): FanoutBudget {
  if (timeoutMs === undefined || !Number.isFinite(timeoutMs) || timeoutMs <= 0) {
    return { ...DEFAULT_FANOUT_BUDGET };
  }
  const hard = Math.max(0, Math.floor(timeoutMs));
  return {
    concurrency: DEFAULT_FANOUT_BUDGET.concurrency,
    softDeadlineMs: Math.min(DEFAULT_FANOUT_BUDGET.softDeadlineMs, hard),
    hardDeadlineMs: hard,
  };
}

// 可参与共识合并的结果契约
export interface RankableResult {
  // 结果标题
  title: string;
  // 结果 URL
  url: string;
  // 结果正文或摘要
  content: string;
}

// 单源有序结果（顺序即源内排名）
export interface RankedProviderEntries<T extends RankableResult> {
  // 源 ID
  providerId: string;
  // 按源内排名排列的结果
  results: readonly T[];
}

// 共识合并累积项
interface ConsensusAccumulator<T extends RankableResult> {
  // 当前保留的结果对象
  source: T;
  // 命中该 URL 的源数量
  engines: number;
  // 命中该 URL 的源集合（同一源内重复不重复计数）
  providers: Set<string>;
  // 观察到的最佳（最小）源内排名
  bestRank: number;
  // 首次出现顺序（最终稳定排序用）
  order: number;
}

// 规范化预算（钳制非法值并保证硬截止不小于软截止）
export function normalizeFanoutBudget(input?: Partial<FanoutBudget>): FanoutBudget {
  const concurrency = clampInteger(input?.concurrency, DEFAULT_FANOUT_BUDGET.concurrency, 1, 32);
  const softDeadlineMs = clampInteger(input?.softDeadlineMs, DEFAULT_FANOUT_BUDGET.softDeadlineMs, 0, 120_000);
  const hardDeadlineMs = clampInteger(input?.hardDeadlineMs, DEFAULT_FANOUT_BUDGET.hardDeadlineMs, 0, 300_000);
  return {
    concurrency,
    softDeadlineMs,
    hardDeadlineMs: Math.max(softDeadlineMs, hardDeadlineMs),
  };
}

// 钳制整数到区间内（非有限值回退默认）
function clampInteger(value: number | undefined, fallback: number, min: number, max: number): number {
  if (value === undefined || !Number.isFinite(value)) {
    return fallback;
  }
  return Math.min(max, Math.max(min, Math.floor(value)));
}

// 可中断延迟（信号触发时立即返回，避免悬挂定时器）
function delayUntil(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise<void>((resolve) => {
    if (ms <= 0 || signal.aborted) {
      resolve();
      return;
    }
    // 完成回调（同时清理定时器与监听）
    const finish = (): void => {
      clearTimeout(timer);
      signal.removeEventListener('abort', finish);
      resolve();
    };
    // 延迟定时器
    const timer = setTimeout(finish, ms);
    signal.addEventListener('abort', finish, { once: true });
  });
}

// 归一化 URL 去重键（小写主机去 www、去尾斜杠、保留查询、丢弃片段）
export function canonicalResultKey(rawUrl: string): string {
  try {
    const url = new URL(rawUrl);
    const host = url.hostname.toLowerCase().replace(/^www\./, '');
    let path = url.pathname;
    if (path.length > 1 && path.endsWith('/')) {
      path = path.slice(0, -1);
    }
    return `${host}${path}${url.search}`;
  } catch {
    return rawUrl.trim().toLowerCase();
  }
}

// 合并多源结果（命中源数优先，其次最佳排名，再按首次出现顺序）
export function mergeConsensusResults<T extends RankableResult>(
  entries: ReadonlyArray<RankedProviderEntries<T>>,
  limit: number,
): T[] {
  // URL 去重键 → 累积项
  const merged = new Map<string, ConsensusAccumulator<T>>();
  for (const entry of entries) {
    entry.results.forEach((source, rank) => {
      const key = canonicalResultKey(source.url);
      const existing = merged.get(key);
      if (!existing) {
        merged.set(key, {
          source: { ...source },
          engines: 1,
          providers: new Set([entry.providerId]),
          bestRank: rank,
          order: merged.size,
        });
        return;
      }
      // 同一源内的重复 URL 只计一次命中引擎数
      if (!existing.providers.has(entry.providerId)) {
        existing.providers.add(entry.providerId);
        existing.engines += 1;
      }
      if (rank < existing.bestRank) {
        existing.bestRank = rank;
        existing.source.title = source.title;
        existing.source.url = source.url;
      }
      // 摘要取更长的一份，避免短摘要覆盖信息量更大的结果
      if (source.content.length > existing.source.content.length) {
        existing.source.content = source.content;
      }
    });
  }
  // 排序后截断（limit 非法时按 0 处理）
  const max = Number.isFinite(limit) ? Math.max(0, Math.floor(limit)) : 0;
  return [...merged.values()]
    .sort((a, b) => b.engines - a.engines || a.bestRank - b.bestRank || a.order - b.order)
    .slice(0, max)
    .map((item) => item.source);
}

// 扇出执行（并发上限 + 软硬双截止；返回时中止未完成任务）
export async function runFanoutTasks<T>(options: {
  // 待执行任务列表
  tasks: readonly FanoutTask<T>[];
  // 预算覆盖（缺省用默认值）
  budget?: Partial<FanoutBudget>;
  // 调用方取消信号
  signal?: AbortSignal;
}): Promise<FanoutOutcome<T>> {
  const budget = normalizeFanoutBudget(options.budget);
  const tasks = options.tasks;
  // 内部取消控制器（返回时中止遗留任务）
  const internal = new AbortController();
  const signal = options.signal ? AbortSignal.any([options.signal, internal.signal]) : internal.signal;
  // 成功槽位（按任务顺序）
  const successes: Array<{ id: string; value: T } | undefined> = new Array(tasks.length).fill(undefined);
  // 失败槽位（按任务顺序）
  const failures: Array<{ id: string; message: string } | undefined> = new Array(tasks.length).fill(undefined);
  // 任务是否已启动
  const started: boolean[] = new Array(tasks.length).fill(false);
  // 任务是否已结算
  const settled: boolean[] = new Array(tasks.length).fill(false);
  // 成功计数
  let successCount = 0;
  // 失败计数
  let failureCount = 0;
  // 首个成功回调
  let notifyFirstSuccess: (() => void) | undefined;
  const firstSuccess = new Promise<void>((resolve) => {
    notifyFirstSuccess = resolve;
  });
  // 下一个待领取任务下标
  let cursor = 0;

  // 单个工作协程：循环领取任务直至耗尽
  const worker = async (): Promise<void> => {
    for (;;) {
      const index = cursor;
      cursor += 1;
      if (index >= tasks.length) return;
      const task = tasks[index];
      started[index] = true;
      try {
        const value = await task.run(signal);
        successes[index] = { id: task.id, value };
        successCount += 1;
        notifyFirstSuccess?.();
      } catch (error) {
        failures[index] = { id: task.id, message: error instanceof Error ? error.message : String(error) };
        failureCount += 1;
      } finally {
        settled[index] = true;
      }
    }
  };

  // 工作协程数量不超过任务数与并发上限
  const workerCount = Math.max(1, Math.min(budget.concurrency, tasks.length));
  const all = Promise.all(Array.from({ length: workerCount }, () => worker()));
  // 硬截止命中标记（只有硬截止到期才算总超时）
  let hardDeadlineHit = false;
  const hardTimer = setTimeout(() => {
    hardDeadlineHit = true;
  }, budget.hardDeadlineMs);
  // 先等软截止或全部结算
  await Promise.race([all, delayUntil(budget.softDeadlineMs, signal)]);
  // 软截止时仍无成功：继续等首个成功或硬截止
  const needsFirstSuccess = successCount === 0 && failureCount < tasks.length;
  if (needsFirstSuccess) {
    const remaining = Math.max(0, budget.hardDeadlineMs - budget.softDeadlineMs);
    await Promise.race([all, firstSuccess, delayUntil(remaining, signal)]);
  }
  clearTimeout(hardTimer);
  internal.abort();
  // 收集返回时仍未完成任务
  const stragglers: string[] = [];
  for (let index = 0; index < tasks.length; index += 1) {
    if (started[index] && !settled[index]) {
      stragglers.push(tasks[index].id);
    }
  }
  // 过滤空槽位并按任务顺序返回
  const successList: Array<{ id: string; value: T }> = [];
  const failureList: Array<{ id: string; message: string }> = [];
  for (const item of successes) {
    if (item) successList.push(item);
  }
  for (const item of failures) {
    if (item) failureList.push(item);
  }
  // info 软截止提前返回时，未完成源只是让位结果，不计入超时失败
  return {
    successes: successList,
    failures: failureList,
    stragglers,
    timedOut: hardDeadlineHit && stragglers.length > 0,
  };
}
