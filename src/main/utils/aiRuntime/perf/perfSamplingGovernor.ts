/**
 * perfSamplingGovernor — 看门狗运行时采样的降频、过期丢弃与恢复核心。
 *
 * 口径：
 * - 正常态每次定时 tick 采样；连续采样异常达到阈值后进入有界降频窗口；
 * - 降频窗口内按放大且封顶的有效间隔采样，其余 tick 计入跳过，不写任何样本；
 * - 定时 tick 间隔超过新鲜度上限视为过期采样，直接丢弃并计数，绝不写入窗口伪造通过；
 * - 采样成功即退出降频并恢复常频，窗口自然到期也会强制重采一次；
 * - 全部计数只增不减，供快照观测，降频与丢弃状态对调用方始终可见。
 */

import {
  DEFAULT_PERF_DOWNGRADE_FAILURE_THRESHOLD,
  DEFAULT_PERF_DOWNGRADE_FACTOR,
  DEFAULT_PERF_DOWNGRADE_WINDOW_MS,
  MAX_PERF_DOWNGRADE_FAILURE_THRESHOLD,
  MAX_PERF_DOWNGRADE_FACTOR,
  MAX_PERF_DOWNGRADE_WINDOW_MS,
  MAX_PERF_SAMPLING_INTERVAL_MS,
  MAX_PERF_SAMPLE_FRESHNESS_MS,
  MIN_PERF_DOWNGRADE_WINDOW_MS,
  type PerfSamplingDecision,
  type PerfSamplingGovernorOptions,
  type PerfSamplingState,
  type PerfSamplingStats,
} from './perfSamplingGovernorTypes';

/** 默认新鲜度相对采样间隔的倍数 */
const DEFAULT_FRESHNESS_INTERVAL_FACTOR = 3;

/** 整数钳制 */
function clampInt(value: number, min: number, max: number): number {
  const parsed = Number.isFinite(value) ? Math.floor(value) : min;
  return Math.min(Math.max(parsed, min), max);
}

/** 浮点钳制 */
function clampNumber(value: number, min: number, max: number): number {
  const parsed = Number.isFinite(value) ? value : min;
  return Math.min(Math.max(parsed, min), max);
}

/** 运行时采样节流器 */
export class PerfSamplingGovernor {
  /** 常频采样间隔 */
  private readonly sampleIntervalMs: number;
  /** 降频有效间隔 */
  private readonly effectiveIntervalMs: number;
  /** 降频窗口时长 */
  private readonly downgradeWindowMs: number;
  /** 连续失败阈值 */
  private readonly failureThreshold: number;
  /** 新鲜度上限 */
  private readonly freshnessMs: number;
  /** 当前状态 */
  private state: PerfSamplingState = 'normal';
  /** 降频窗口结束时间 */
  private downgradeUntil: number | null = null;
  /** 最近一次 tick 时间 */
  private lastTickAt: number | null = null;
  /** 最近一次采样时间 */
  private lastSampleAt: number | null = null;
  /** tick 总数 */
  private ticks = 0;
  /** 采样尝试次数 */
  private sampled = 0;
  /** 跳过次数 */
  private skipped = 0;
  /** 过期丢弃次数 */
  private discarded = 0;
  /** 失败次数 */
  private failures = 0;
  /** 连续失败次数 */
  private consecutiveFailures = 0;
  /** 降频次数 */
  private downgrades = 0;
  /** 恢复次数 */
  private recoveries = 0;
  /** 最近过期丢弃时间 */
  private lastDiscardedAt: number | null = null;
  /** 最近失败时间 */
  private lastFailureAt: number | null = null;
  /** 最近失败信息 */
  private lastFailureMessage: string | null = null;

  constructor(options: PerfSamplingGovernorOptions) {
    this.sampleIntervalMs = clampInt(options.sampleIntervalMs, 1, MAX_PERF_SAMPLING_INTERVAL_MS);
    const factor = clampNumber(
      options.downgradeFactor ?? DEFAULT_PERF_DOWNGRADE_FACTOR,
      1,
      MAX_PERF_DOWNGRADE_FACTOR,
    );
    const maxIntervalMs = clampInt(
      options.maxIntervalMs ?? MAX_PERF_SAMPLING_INTERVAL_MS,
      this.sampleIntervalMs,
      MAX_PERF_SAMPLING_INTERVAL_MS,
    );
    this.effectiveIntervalMs = Math.min(Math.round(this.sampleIntervalMs * factor), maxIntervalMs);
    this.downgradeWindowMs = clampInt(
      options.downgradeWindowMs ?? DEFAULT_PERF_DOWNGRADE_WINDOW_MS,
      MIN_PERF_DOWNGRADE_WINDOW_MS,
      MAX_PERF_DOWNGRADE_WINDOW_MS,
    );
    this.failureThreshold = clampInt(
      options.failureThreshold ?? DEFAULT_PERF_DOWNGRADE_FAILURE_THRESHOLD,
      1,
      MAX_PERF_DOWNGRADE_FAILURE_THRESHOLD,
    );
    this.freshnessMs = clampInt(
      options.freshnessMs ?? this.sampleIntervalMs * DEFAULT_FRESHNESS_INTERVAL_FACTOR,
      0,
      MAX_PERF_SAMPLE_FRESHNESS_MS,
    );
  }

  /**
   * 处理一次定时 tick，返回采样决策。
   * @param now 当前时间戳
   */
  beginTick(now: number): PerfSamplingDecision {
    this.ticks += 1;
    const previousTickAt = this.lastTickAt;
    this.lastTickAt = now;
    if (this.state === 'downgraded' && this.downgradeUntil !== null && now >= this.downgradeUntil) {
      this.recover();
      this.sampled += 1;
      this.lastSampleAt = now;
      return { kind: 'sample', state: this.state, stale: false, nextSampleAt: null };
    }
    if (previousTickAt !== null && now - previousTickAt > this.freshnessMs) {
      this.discarded += 1;
      this.lastDiscardedAt = now;
      return { kind: 'discard', state: this.state, stale: true, nextSampleAt: this.nextSampleAt() };
    }
    if (this.state === 'downgraded' && !this.isDue(now)) {
      this.skipped += 1;
      return { kind: 'skip', state: this.state, stale: false, nextSampleAt: this.nextSampleAt() };
    }
    this.sampled += 1;
    this.lastSampleAt = now;
    return { kind: 'sample', state: this.state, stale: false, nextSampleAt: this.nextSampleAt() };
  }

  /**
   * 记录一次采样成功；降频中成功即恢复常频。
   * @param now 当前时间戳
   */
  recordSuccess(now: number): void {
    this.consecutiveFailures = 0;
    this.lastSampleAt = now;
    if (this.state === 'downgraded') {
      this.recover();
    }
  }

  /**
   * 记录一次采样异常；连续异常达到阈值后进入或延长降频窗口。
   * @param now 当前时间戳
   * @param message 异常信息
   */
  recordFailure(now: number, message: string): void {
    this.failures += 1;
    this.consecutiveFailures += 1;
    this.lastFailureAt = now;
    this.lastFailureMessage = message;
    if (this.consecutiveFailures < this.failureThreshold) {
      return;
    }
    if (this.state !== 'downgraded') {
      this.downgrades += 1;
    }
    this.state = 'downgraded';
    this.downgradeUntil = now + this.downgradeWindowMs;
    this.lastSampleAt = now;
  }

  /** 读取可观测统计快照 */
  snapshot(): PerfSamplingStats {
    const awaitingFreshSample =
      this.lastDiscardedAt !== null &&
      (this.lastSampleAt === null || this.lastDiscardedAt > this.lastSampleAt);
    return {
      state: this.state,
      sampleIntervalMs: this.sampleIntervalMs,
      effectiveIntervalMs: this.effectiveIntervalMs,
      downgradeUntil: this.downgradeUntil,
      freshnessMs: this.freshnessMs,
      ticks: this.ticks,
      sampled: this.sampled,
      skipped: this.skipped,
      discarded: this.discarded,
      failures: this.failures,
      consecutiveFailures: this.consecutiveFailures,
      downgrades: this.downgrades,
      recoveries: this.recoveries,
      lastSampleAt: this.lastSampleAt,
      lastDiscardedAt: this.lastDiscardedAt,
      lastFailureAt: this.lastFailureAt,
      lastFailureMessage: this.lastFailureMessage,
      degraded: this.state !== 'normal' || this.consecutiveFailures > 0 || awaitingFreshSample,
    };
  }

  /** 清空统计并回到常频（定时器状态不受影响） */
  reset(): void {
    this.state = 'normal';
    this.downgradeUntil = null;
    this.lastTickAt = null;
    this.lastSampleAt = null;
    this.ticks = 0;
    this.sampled = 0;
    this.skipped = 0;
    this.discarded = 0;
    this.failures = 0;
    this.consecutiveFailures = 0;
    this.downgrades = 0;
    this.recoveries = 0;
    this.lastDiscardedAt = null;
    this.lastFailureAt = null;
    this.lastFailureMessage = null;
  }

  /** 当前是否已到采样时刻 */
  private isDue(now: number): boolean {
    return this.lastSampleAt === null || now - this.lastSampleAt >= this.effectiveIntervalMs;
  }

  /** 计算下一次采样时间（常频无固定间隔） */
  private nextSampleAt(): number | null {
    if (this.state !== 'downgraded' || this.lastSampleAt === null) {
      return null;
    }
    return this.lastSampleAt + this.effectiveIntervalMs;
  }

  /** 回到常频并累计恢复次数 */
  private recover(): void {
    this.state = 'normal';
    this.downgradeUntil = null;
    this.consecutiveFailures = 0;
    this.recoveries += 1;
  }
}
