/**
 * compactionPhaseCore — 压缩分相的事件循环让出与相位标记（纯核心，无 IO）
 *
 * 长会话压缩由多段同步计算组成（扫描历史、估算 token、序列化全量会话文件），
 * 单段即可长时间占用事件循环。本模块提供：
 * - 命名相位标记：把同步段归入 `compaction.prepare` / `compaction.snapcompact` /
 *   `session.rewrite`，阻塞可归因而不是记作未知；
 * - 显式让出：相位之间交还一次事件循环，主线程可处理渲染与网络回调；
 * - 相位耗时记录：供观测读取单段最坏耗时与合计耗时。
 */

/** 压缩准备相位（历史扫描与 token 估算） */
export const COMPACTION_PREPARE_PHASE = 'compaction.prepare';

/** 归档压缩相位（归档输入构造与发送前投影） */
export const COMPACTION_SNAPCOMPACT_PHASE = 'compaction.snapcompact';

/** 全量重写相位（整份会话文件序列化与落盘） */
export const SESSION_REWRITE_PHASE = 'session.rewrite';

/** 相位耗时记录上限（超出淘汰最旧，避免长会话无限累积） */
const LOOP_PHASE_RECORD_LIMIT = 500;

/** 单条相位耗时记录 */
export interface LoopPhaseRecord {
  /** 相位名 */
  name: string;
  /** 开始时刻（毫秒时间戳） */
  startedAt: number;
  /** 持续时长（毫秒） */
  durationMs: number;
  /** 嵌套深度（0 为最外层） */
  depth: number;
}

/** 相位耗时聚合 */
export interface LoopPhaseSummary {
  /** 相位名 */
  name: string;
  /** 记录条数 */
  count: number;
  /** 合计时长（毫秒） */
  totalMs: number;
  /** 单条最长时长（毫秒） */
  maxMs: number;
}

/** 进行中的相位句柄 */
interface LoopPhaseHandle {
  /** 相位名 */
  name: string;
  /** 开始时刻 */
  startedAt: number;
  /** 嵌套深度 */
  depth: number;
}

/** 已完成相位记录（有界保留） */
const completedPhases: LoopPhaseRecord[] = [];

/** 进行中相位栈（嵌套标记共享同一栈，便于归因外层/内层） */
const phaseStack: LoopPhaseHandle[] = [];

/** 当前时间源（测试可注入，缺省 Date.now） */
let nowProvider: () => number = () => Date.now();

/** 测试钩子：替换时间源（传 null 恢复默认） */
export function overrideLoopPhaseClockForTest(clock: (() => number) | null): void {
  nowProvider = clock ?? (() => Date.now());
}

/** 开启一个相位标记，返回句柄（必须与 {@link endLoopPhase} 成对使用） */
export function beginLoopPhase(name: string): LoopPhaseHandle {
  const handle: LoopPhaseHandle = {
    name,
    startedAt: nowProvider(),
    depth: phaseStack.length,
  };
  phaseStack.push(handle);
  return handle;
}

/** 结束一个相位标记并记录耗时；句柄与栈顶不一致时按句柄自身信息记账 */
export function endLoopPhase(handle: LoopPhaseHandle): LoopPhaseRecord {
  const index = phaseStack.lastIndexOf(handle);
  if (index >= 0) {
    phaseStack.splice(index, 1);
  }
  const record: LoopPhaseRecord = {
    name: handle.name,
    startedAt: handle.startedAt,
    durationMs: Math.max(0, nowProvider() - handle.startedAt),
    depth: handle.depth,
  };
  completedPhases.push(record);
  if (completedPhases.length > LOOP_PHASE_RECORD_LIMIT) {
    completedPhases.splice(0, completedPhases.length - LOOP_PHASE_RECORD_LIMIT);
  }
  return record;
}

/** 同步执行一个命名相位（异常也保证结束记账） */
export function withLoopPhase<T>(name: string, run: () => T): T {
  const handle = beginLoopPhase(name);
  try {
    return run();
  } finally {
    endLoopPhase(handle);
  }
}

/** 异步执行一个命名相位（异常也保证结束记账） */
export async function withLoopPhaseAsync<T>(
  name: string,
  run: () => Promise<T>,
): Promise<T> {
  const handle = beginLoopPhase(name);
  try {
    return await run();
  } finally {
    endLoopPhase(handle);
  }
}

/** 当前最内层相位名（无进行中相位时 undefined） */
export function currentLoopPhase(): string | undefined {
  return phaseStack[phaseStack.length - 1]?.name;
}

/**
 * 让出一次事件循环
 *
 * 以 `setImmediate` 排队，确保本轮同步计算结束后立即归还主线程一次，
 * 待处理的任务与回调先于后续相位执行。
 */
export function yieldToEventLoop(): Promise<void> {
  return new Promise<void>((resolve) => {
    setImmediate(resolve);
  });
}

/**
 * 分相执行一组同步任务，每个任务后让出一次事件循环
 *
 * 压缩主链把可分割的同步段（逐块估算、逐段序列化）拆成薄片交给本函数，
 * 单次阻塞被限制在单块耗时内。
 */
export async function runLoopPhasedChunks(
  phaseName: string,
  chunks: ReadonlyArray<() => void>,
): Promise<void> {
  for (const chunk of chunks) {
    withLoopPhase(phaseName, chunk);
    await yieldToEventLoop();
  }
}

/** 读取已完成相位记录（按完成顺序，返回副本） */
export function readLoopPhaseRecords(): LoopPhaseRecord[] {
  return completedPhases.map((record) => ({ ...record }));
}

/** 按相位名聚合耗时统计（保持首次出现顺序） */
export function summarizeLoopPhaseRecords(
  records: readonly LoopPhaseRecord[] = completedPhases,
): LoopPhaseSummary[] {
  const summaries = new Map<string, LoopPhaseSummary>();
  for (const record of records) {
    const current = summaries.get(record.name);
    if (current) {
      current.count += 1;
      current.totalMs += record.durationMs;
      current.maxMs = Math.max(current.maxMs, record.durationMs);
      continue;
    }
    summaries.set(record.name, {
      name: record.name,
      count: 1,
      totalMs: record.durationMs,
      maxMs: record.durationMs,
    });
  }
  return [...summaries.values()];
}

/**
 * 读取指定分位的耗时（分位值按升序取最近秩）
 *
 * @param records 记录
 * @param percentile 分位（0~1），如 0.95
 * @returns 该分位耗时（无记录时 0）
 */
export function loopPhaseDurationPercentile(
  records: readonly LoopPhaseRecord[],
  percentile: number,
): number {
  if (records.length === 0) {
    return 0;
  }
  const sorted = records.map((record) => record.durationMs).sort((left, right) => left - right);
  const clamped = Math.min(1, Math.max(0, Number.isFinite(percentile) ? percentile : 0));
  const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil(clamped * sorted.length) - 1));
  return sorted[index];
}

/** 测试钩子：清空相位记录与进行中栈 */
export function resetLoopPhaseRecordsForTest(): void {
  completedPhases.length = 0;
  phaseStack.length = 0;
}
