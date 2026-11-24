/**
 * DAP 会话复用可观测
 *
 * 口径：
 * - 统计命中/未命中/回退/超时/清理计数，失败原因只保留最近有界条数；
 * - 失败原因按长度截断，快照读取返回只读拷贝；
 * - 汇总日志按最小间隔节流，事件密集时不刷屏。
 */

/** 复用失败记录上限 */
export const DAP_REUSE_FAILURE_LIMIT = 20;

/** 单条失败原因最大字符数 */
export const DAP_REUSE_REASON_MAX_CHARS = 240;

/** 汇总日志最小间隔（毫秒） */
export const DAP_REUSE_LOG_INTERVAL_MS = 60_000;

/** 复用失败类别 */
export type DapReuseFailureKind = 'fallback' | 'timeout';

/** 复用计数 */
export interface DapReuseCounters {
  /** 复用命中 */
  hit: number;
  /** 复用未命中（池内无可用会话） */
  miss: number;
  /** 复用失败回退全量启动 */
  fallback: number;
  /** 复用超时 */
  timeout: number;
  /** 空闲池条目清理 */
  cleanup: number;
}

/** 复用失败记录 */
export interface DapReuseFailure {
  /** 发生时间（毫秒） */
  at: number;
  /** 失败类别 */
  kind: DapReuseFailureKind;
  /** 失败原因（已截断） */
  reason: string;
}

/** 复用观测快照 */
export interface DapReuseSnapshot {
  /** 计数 */
  counters: DapReuseCounters;
  /** 按原因统计的清理数 */
  cleanupByReason: Record<string, number>;
  /** 最近失败（按时间升序，有界） */
  recentFailures: DapReuseFailure[];
  /** 最近一次失败 */
  lastFailure?: DapReuseFailure;
  /** 快照读取时间（毫秒） */
  readAt: number;
}

/** 观测选项 */
export interface DapReuseObservabilityOptions {
  /** 时钟（测试注入） */
  now?: () => number;
  /** 失败记录上限 */
  failureLimit?: number;
  /** 汇总日志最小间隔（毫秒） */
  logIntervalMs?: number;
  /** 汇总日志出口（缺省不输出） */
  logSink?: (line: string) => void;
}

/** 复用步骤超时错误 */
export class DapReuseTimeoutError extends Error {
  /**
   * @param message 错误说明
   */
  constructor(message: string) {
    super(message);
    this.name = 'DapReuseTimeoutError';
  }
}

/**
 * 判断错误是否为复用步骤超时。
 * @param error 错误值
 * @returns 是否超时
 */
export function isDapReuseTimeoutError(error: unknown): boolean {
  return error instanceof DapReuseTimeoutError;
}

/** 归一失败原因：去换行、裁剪空白并截断 */
function normalizeReason(reason: string): string {
  const flat = reason.replace(/\s+/g, ' ').trim();
  return flat.length > DAP_REUSE_REASON_MAX_CHARS
    ? `${flat.slice(0, DAP_REUSE_REASON_MAX_CHARS)}…`
    : flat;
}

/** 生成低频汇总日志行 */
function formatSummary(counters: DapReuseCounters, lastFailure?: DapReuseFailure): string {
  const base =
    `[ide-dap] 会话复用统计 hit=${counters.hit} miss=${counters.miss}` +
    ` fallback=${counters.fallback} timeout=${counters.timeout} cleanup=${counters.cleanup}`;
  return lastFailure
    ? `${base} last=${lastFailure.kind}:${lastFailure.reason}`
    : base;
}

/** 复用可观测器 */
export class DapReuseObservability {
  /** 计数 */
  private readonly counters: DapReuseCounters = {
    hit: 0,
    miss: 0,
    fallback: 0,
    timeout: 0,
    cleanup: 0,
  };
  /** 按原因统计的清理数 */
  private readonly cleanupByReason: Record<string, number> = {};
  /** 最近失败（有界） */
  private readonly failures: DapReuseFailure[] = [];
  /** 最近一次失败 */
  private lastFailure: DapReuseFailure | undefined;
  /** 时钟 */
  private readonly now: () => number;
  /** 失败记录上限 */
  private readonly failureLimit: number;
  /** 汇总日志最小间隔 */
  private readonly logIntervalMs: number;
  /** 汇总日志出口 */
  private readonly logSink: ((line: string) => void) | undefined;
  /** 上次汇总日志时间 */
  private lastLogAt = Number.NEGATIVE_INFINITY;

  /**
   * @param options 观测选项
   */
  constructor(options: DapReuseObservabilityOptions = {}) {
    this.now = options.now ?? (() => Date.now());
    this.failureLimit = Math.max(1, options.failureLimit ?? DAP_REUSE_FAILURE_LIMIT);
    this.logIntervalMs = Math.max(0, options.logIntervalMs ?? DAP_REUSE_LOG_INTERVAL_MS);
    this.logSink = options.logSink;
  }

  /** 记录一次复用命中 */
  recordHit(): void {
    this.counters.hit += 1;
    this.maybeLog();
  }

  /** 记录一次复用未命中 */
  recordMiss(): void {
    this.counters.miss += 1;
    this.maybeLog();
  }

  /**
   * 记录一次复用失败回退；超时同时计入超时计数。
   * @param input 失败原因与是否超时
   */
  recordFallback(input: { reason: string; timedOut?: boolean }): void {
    this.counters.fallback += 1;
    if (input.timedOut === true) {
      this.counters.timeout += 1;
    }
    this.pushFailure(input.timedOut === true ? 'timeout' : 'fallback', input.reason);
    this.maybeLog();
  }

  /**
   * 记录一次空闲池条目清理。
   * @param reason 清理原因
   */
  recordCleanup(reason: string): void {
    this.counters.cleanup += 1;
    const key = reason.trim() || 'unknown';
    this.cleanupByReason[key] = (this.cleanupByReason[key] ?? 0) + 1;
    this.maybeLog();
  }

  /** 读取有界快照（只读拷贝） */
  snapshot(): DapReuseSnapshot {
    return {
      counters: { ...this.counters },
      cleanupByReason: { ...this.cleanupByReason },
      recentFailures: this.failures.map((failure) => ({ ...failure })),
      ...(this.lastFailure ? { lastFailure: { ...this.lastFailure } } : {}),
      readAt: this.now(),
    };
  }

  /** 重置计数与失败记录（测试/会话重置） */
  reset(): void {
    this.counters.hit = 0;
    this.counters.miss = 0;
    this.counters.fallback = 0;
    this.counters.timeout = 0;
    this.counters.cleanup = 0;
    this.failures.length = 0;
    this.lastFailure = undefined;
    for (const key of Object.keys(this.cleanupByReason)) {
      delete this.cleanupByReason[key];
    }
    this.lastLogAt = Number.NEGATIVE_INFINITY;
  }

  /** 追加失败记录并保持窗口有界 */
  private pushFailure(kind: DapReuseFailureKind, reason: string): void {
    const failure: DapReuseFailure = {
      at: this.now(),
      kind,
      reason: normalizeReason(reason),
    };
    this.failures.push(failure);
    if (this.failures.length > this.failureLimit) {
      this.failures.splice(0, this.failures.length - this.failureLimit);
    }
    this.lastFailure = failure;
  }

  /** 按最小间隔输出汇总日志 */
  private maybeLog(): void {
    if (!this.logSink) {
      return;
    }
    const at = this.now();
    if (at - this.lastLogAt < this.logIntervalMs) {
      return;
    }
    this.lastLogAt = at;
    this.logSink(formatSummary(this.counters, this.lastFailure));
  }
}
