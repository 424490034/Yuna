// info Trace 存储服务
// info 提供 trace 数据的持久化存储能力
// info 当前实现为内存存储，后续可扩展为数据库存储
// info 负责：
// info   - 存储 trace span 数据
// info   - 按 traceId 查询 span 列表
// info   - 按时间范围清理过期数据
// info   - 提供基本的统计信息

import { aiLogger } from '../../../logger';

const logger = aiLogger;

// info 存储的 span 实体
export interface StoredSpan {
  spanId: string;
  traceId: string;
  parentSpanId?: string;
  name: string;
  kind: string;
  startTime: number;
  endTime: number;
  attributes: Record<string, string | number | boolean>;
  status: string;
  serviceName?: string;
}

// info Trace 存储服务
export class TraceStorageService {
  private spans: Map<string, StoredSpan[]> = new Map();
  private maxSpans: number;

  // info 默认最大 span 数量（10000）
  private static readonly DEFAULT_MAX_SPANS = 10000;

  constructor(maxSpans?: number) {
    this.maxSpans = maxSpans ?? TraceStorageService.DEFAULT_MAX_SPANS;
  }

  // info 存储 span
  storeSpan(span: StoredSpan): void {
    const traceSpans = this.spans.get(span.traceId) || [];
    traceSpans.push(span);
    this.spans.set(span.traceId, traceSpans);

    // 检查是否需要清理
    this.enforceMaxSpans();
  }

  // info 批量存储 span
  storeSpans(spans: StoredSpan[]): void {
    for (const span of spans) {
      this.storeSpan(span);
    }
  }

  // info 按 traceId 查询 span 列表
  getTraceSpans(traceId: string): StoredSpan[] {
    return this.spans.get(traceId) || [];
  }

  // info 获取所有 trace ID
  getAllTraceIds(): string[] {
    return Array.from(this.spans.keys());
  }

  // info 获取总 span 数量
  getSpanCount(): number {
    let count = 0;
    for (const traceSpans of this.spans.values()) {
      count += traceSpans.length;
    }
    return count;
  }

  // info 清理过期 trace 数据
  clearExpiredTraces(maxAgeMs: number): number {
    const now = Date.now();
    let removedCount = 0;

    for (const [traceId, traceSpans] of this.spans.entries()) {
      // 如果 trace 的所有 span 都过期，清除整个 trace
      const allExpired = traceSpans.every((span) => now - span.endTime > maxAgeMs);
      if (allExpired) {
        this.spans.delete(traceId);
        removedCount += traceSpans.length;
      }
    }

    if (removedCount > 0) {
      logger.info('[TraceStorageService] 已清理过期 trace', {
        removedCount,
        remainingCount: this.getSpanCount(),
      });
    }

    return removedCount;
  }

  // info 清除所有数据
  clear(): void {
    this.spans.clear();
    logger.info('[TraceStorageService] 已清除所有数据');
  }

  // info 强制最大 span 数量
  // info 使用 LRU 策略清除最旧的 trace
  private enforceMaxSpans(): void {
    const totalCount = this.getSpanCount();
    if (totalCount <= this.maxSpans) return;

    // 按最早 endTime 排序，删除最旧的 trace
    const sortedTraces = Array.from(this.spans.entries())
      .map(([traceId, traceSpans]) => ({
        traceId,
        latestEndTime: Math.max(...traceSpans.map((s) => s.endTime)),
        count: traceSpans.length,
      }))
      .sort((a, b) => a.latestEndTime - b.latestEndTime);

    let removedCount = 0;
    while (this.getSpanCount() > this.maxSpans && sortedTraces.length > 0) {
      const oldest = sortedTraces.shift();
      if (oldest) {
        this.spans.delete(oldest.traceId);
        removedCount += oldest.count;
      }
    }

    logger.info('[TraceStorageService] 已清理超量 span', {
      removedCount,
      currentCount: this.getSpanCount(),
    });
  }
}

// info 单例实例
export const traceStorageService = new TraceStorageService();