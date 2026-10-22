/**
 * 轻量性能剖析器（span 计时）
 *
 * 口径：
 * - span 支持嵌套与标签，结束即产出耗时记录；
 * - 支持按名称聚合（次数 / 总耗时 / 平均 / p95）；
 * - 未结束的 span 可在快照中标注为「进行中」，不会被丢弃。
 */

/** span 状态 */
export type ProfileSpanStatus = 'running' | 'completed';

/** span 记录 */
export interface ProfileSpan {
  /** span id */
  id: string;
  /** span 名称 */
  name: string;
  /** 父 span id */
  parentId?: string;
  /** 开始时间（毫秒） */
  startedAt: number;
  /** 结束时间（毫秒，进行中缺省） */
  endedAt?: number;
  /** 耗时（毫秒，进行中缺省） */
  durationMs?: number;
  /** 状态 */
  status: ProfileSpanStatus;
  /** 标签 */
  tags?: Record<string, string | number | boolean>;
}

/** 聚合结论 */
export interface ProfileAggregate {
  /** span 名称 */
  name: string;
  /** 次数 */
  count: number;
  /** 总耗时 */
  totalMs: number;
  /** 平均耗时 */
  averageMs: number;
  /** p95 耗时 */
  p95Ms: number;
}

/** 剖析器选项 */
export interface ProfilerOptions {
  /** 记录上限（超出丢弃最旧） */
  limit?: number;
  /** 时钟（可注入） */
  now?: () => number;
}

/** 剖析器 */
export interface Profiler {
  /** 开始一个 span，返回结束函数 */
  start(name: string, tags?: Record<string, string | number | boolean>): (tags?: Record<string, string | number | boolean>) => ProfileSpan;
  /** 读取全部记录（时间正序） */
  records(): ProfileSpan[];
  /** 按名称聚合 */
  aggregate(): ProfileAggregate[];
  /** 清空 */
  clear(): void;
}

/** 分位数（最近秩法） */
function percentile(sorted: readonly number[], ratio: number): number {
  if (sorted.length === 0) {
    return 0;
  }
  const index = Math.min(sorted.length - 1, Math.ceil(sorted.length * ratio) - 1);
  return sorted[Math.max(0, index)];
}

/**
 * 创建剖析器
 *
 * @param options 选项
 * @returns 剖析器实例
 */
export function createProfiler(options: ProfilerOptions = {}): Profiler {
  const limit = Math.max(1, options.limit ?? 500);
  const now = options.now ?? Date.now;
  const spans: ProfileSpan[] = [];
  let sequence = 0;
  let activeSpanId: string | undefined;

  /** 追加记录并裁剪 */
  const push = (span: ProfileSpan): void => {
    spans.push(span);
    while (spans.length > limit) {
      spans.shift();
    }
  };

  return {
    /** 开始一个 span */
    start(name: string, tags?: Record<string, string | number | boolean>) {
      sequence += 1;
      const id = `span_${sequence}`;
      const parentId = activeSpanId;
      const startedAt = now();
      const span: ProfileSpan = {
        id,
        name,
        ...(parentId ? { parentId } : {}),
        startedAt,
        status: 'running',
        ...(tags ? { tags } : {}),
      };
      push(span);
      activeSpanId = id;
      /** 结束 span */
      return (extraTags?: Record<string, string | number | boolean>): ProfileSpan => {
        const endedAt = now();
        span.endedAt = endedAt;
        span.durationMs = Math.max(0, endedAt - startedAt);
        span.status = 'completed';
        if (extraTags) {
          span.tags = { ...(span.tags ?? {}), ...extraTags };
        }
        if (activeSpanId === id) {
          activeSpanId = parentId;
        }
        return span;
      };
    },
    /** 读取全部记录 */
    records(): ProfileSpan[] {
      return [...spans].sort((left, right) => left.startedAt - right.startedAt);
    },
    /** 按名称聚合 */
    aggregate(): ProfileAggregate[] {
      const byName = new Map<string, number[]>();
      for (const span of spans) {
        if (span.status !== 'completed' || typeof span.durationMs !== 'number') {
          continue;
        }
        const bucket = byName.get(span.name) ?? [];
        bucket.push(span.durationMs);
        byName.set(span.name, bucket);
      }
      const result: ProfileAggregate[] = [];
      for (const [name, durations] of byName) {
        const sorted = [...durations].sort((left, right) => left - right);
        const total = sorted.reduce((sum, value) => sum + value, 0);
        result.push({
          name,
          count: sorted.length,
          totalMs: total,
          averageMs: sorted.length > 0 ? total / sorted.length : 0,
          p95Ms: percentile(sorted, 0.95),
        });
      }
      return result.sort((left, right) => right.totalMs - left.totalMs);
    },
    /** 清空 */
    clear(): void {
      spans.length = 0;
      activeSpanId = undefined;
    },
  };
}
