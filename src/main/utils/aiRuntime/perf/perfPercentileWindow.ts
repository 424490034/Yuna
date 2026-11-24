/**
 * perfPercentileWindow — 有界耗时分位窗口（纯内存、定长环形缓冲）。
 *
 * 口径：
 * - 只保留最近 capacity 条样本，超出淘汰最旧样本，内存占用恒定；
 * - 分位采用 nearest-rank：升序第 ceil(p × n) 个样本（1 基），n 为当前样本数；
 * - 非有限值与负值直接丢弃，避免污染统计。
 */

/** 默认窗口容量（足够覆盖短周期 P95，且内存可控） */
export const DEFAULT_PERCENTILE_WINDOW_CAPACITY = 512;

/** 分位快照 */
export interface PerfPercentileSnapshot {
  /** 当前样本数 */
  count: number;
  /** 最小值 */
  min: number;
  /** 最大值 */
  max: number;
  /** 中位数 */
  p50: number;
  /** P95 */
  p95: number;
  /** P99 */
  p99: number;
}

/** 从升序样本取 nearest-rank 分位 */
function percentileFromSorted(sorted: readonly number[], ratio: number): number {
  if (sorted.length === 0) {
    return 0;
  }
  if (ratio <= 0) {
    return sorted[0] ?? 0;
  }
  if (ratio >= 1) {
    return sorted[sorted.length - 1] ?? 0;
  }
  const rank = Math.ceil(ratio * sorted.length);
  const index = Math.min(sorted.length - 1, Math.max(0, rank - 1));
  return sorted[index] ?? 0;
}

/**
 * 计算指定分位（会复制并排序入参，不修改原数组）。
 * @param values 样本集合
 * @param ratio 分位比例（0~1）
 */
export function computePercentile(values: readonly number[], ratio: number): number {
  if (values.length === 0) {
    return 0;
  }
  const sorted = [...values].sort((left, right) => left - right);
  return percentileFromSorted(sorted, ratio);
}

/** 有界分位窗口 */
export class PerfPercentileWindow {
  /** 定长环形缓冲 */
  private readonly buffer: Float64Array;
  /** 最旧样本下标 */
  private head = 0;
  /** 当前样本数 */
  private length = 0;

  constructor(capacity: number = DEFAULT_PERCENTILE_WINDOW_CAPACITY) {
    if (!Number.isFinite(capacity) || capacity <= 0) {
      throw new Error(`[perf] 分位窗口容量必须为正数，收到 ${String(capacity)}`);
    }
    this.buffer = new Float64Array(Math.max(1, Math.floor(capacity)));
  }

  /** 窗口容量 */
  get capacity(): number {
    return this.buffer.length;
  }

  /** 当前样本数 */
  get size(): number {
    return this.length;
  }

  /**
   * 写入一条样本；非有限值或负值返回 false 且不写入。
   * @param value 样本值
   */
  record(value: number): boolean {
    if (!Number.isFinite(value) || value < 0) {
      return false;
    }
    if (this.length < this.buffer.length) {
      this.buffer[(this.head + this.length) % this.buffer.length] = value;
      this.length += 1;
      return true;
    }
    this.buffer[this.head] = value;
    this.head = (this.head + 1) % this.buffer.length;
    return true;
  }

  /** 按写入顺序读取样本（最旧到最新） */
  readSamples(): number[] {
    const samples: number[] = [];
    for (let index = 0; index < this.length; index += 1) {
      samples.push(this.buffer[(this.head + index) % this.buffer.length] ?? 0);
    }
    return samples;
  }

  /** 读取最新样本；窗口为空返回 0 */
  latest(): number {
    if (this.length === 0) {
      return 0;
    }
    return this.buffer[(this.head + this.length - 1) % this.buffer.length] ?? 0;
  }

  /** 生成分位快照 */
  snapshot(): PerfPercentileSnapshot {
    if (this.length === 0) {
      return { count: 0, min: 0, max: 0, p50: 0, p95: 0, p99: 0 };
    }
    const sorted = this.readSamples().sort((left, right) => left - right);
    return {
      count: sorted.length,
      min: sorted[0] ?? 0,
      max: sorted[sorted.length - 1] ?? 0,
      p50: percentileFromSorted(sorted, 0.5),
      p95: percentileFromSorted(sorted, 0.95),
      p99: percentileFromSorted(sorted, 0.99),
    };
  }

  /** 清空样本并保留容量 */
  clear(): void {
    this.head = 0;
    this.length = 0;
  }
}
