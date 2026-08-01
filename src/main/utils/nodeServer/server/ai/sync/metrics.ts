// info 同步操作指标采集器
// info 追踪操作计数、延迟、错误率、请求量

import { aiLogger } from '../../../../logger';

// info 指标条目
interface MetricEntry {
  // info 操作名称
  operation: string;
  // info 操作次数
  count: number;
  // info 成功次数
  successCount: number;
  // info 失败次数
  errorCount: number;
  // info 总耗时（毫秒）
  totalDuration: number;
  // info 最小耗时
  minDuration: number;
  // info 最大耗时
  maxDuration: number;
  // info 最后操作时间
  lastOperationAt: number;
}

// info 指标快照
export interface SyncMetricsSnapshot {
  // info 快照时间
  timestamp: number;
  // info 各操作指标
  operations: Record<string, MetricEntry>;
  // info 汇总指标
  summary: {
    // info 总操作次数
    totalOperations: number;
    // info 总成功次数
    totalSuccess: number;
    // info 总失败次数
    totalError: number;
    // info 成功率
    successRate: number;
    // info 平均延迟
    avgLatency: number;
  };
}

// info 指标采集器
export class SyncMetricsCollector {
  // info 操作指标存储
  private metrics: Map<string, MetricEntry> = new Map();
  // info 采集开始时间
  private startTime: number = Date.now();

  // info 记录操作开始
  recordStart(_operation: string): number {
    return Date.now();
  }

  // info 记录操作成功
  recordSuccess(operation: string, startTime: number): void {
    const duration = Date.now() - startTime;
    this.recordOperation(operation, true, duration);
  }

  // info 记录操作失败
  recordError(operation: string, startTime: number): void {
    const duration = Date.now() - startTime;
    this.recordOperation(operation, false, duration);
  }

  // info 记录操作
  private recordOperation(
    operation: string,
    success: boolean,
    duration: number,
  ): void {
    const existing = this.metrics.get(operation);
    if (existing) {
      existing.count++;
      if (success) {
        existing.successCount++;
      } else {
        existing.errorCount++;
      }
      existing.totalDuration += duration;
      existing.minDuration = Math.min(existing.minDuration, duration);
      existing.maxDuration = Math.max(existing.maxDuration, duration);
      existing.lastOperationAt = Date.now();
    } else {
      this.metrics.set(operation, {
        operation,
        count: 1,
        successCount: success ? 1 : 0,
        errorCount: success ? 0 : 1,
        totalDuration: duration,
        minDuration: duration,
        maxDuration: duration,
        lastOperationAt: Date.now(),
      });
    }
  }

  // info 获取指标快照
  getSnapshot(): SyncMetricsSnapshot {
    const operations: Record<string, MetricEntry> = {};
    let totalOps = 0;
    let totalSuccess = 0;
    let totalError = 0;
    let totalDuration = 0;

    for (const [key, entry] of this.metrics.entries()) {
      operations[key] = { ...entry };
      totalOps += entry.count;
      totalSuccess += entry.successCount;
      totalError += entry.errorCount;
      totalDuration += entry.totalDuration;
    }

    return {
      timestamp: Date.now(),
      operations,
      summary: {
        totalOperations: totalOps,
        totalSuccess,
        totalError,
        successRate: totalOps > 0 ? totalSuccess / totalOps : 1,
        avgLatency: totalOps > 0 ? totalDuration / totalOps : 0,
      },
    };
  }

  // info 获取特定操作指标
  getOperationMetrics(operation: string): MetricEntry | null {
    const entry = this.metrics.get(operation);
    return entry ? { ...entry } : null;
  }

  // info 重置所有指标
  reset(): void {
    this.metrics.clear();
    this.startTime = Date.now();
  }

  // info 获取运行时长（毫秒）
  getUptime(): number {
    return Date.now() - this.startTime;
  }

  // info 定期输出指标日志
  logMetrics(): void {
    const snapshot = this.getSnapshot();
    aiLogger.info(
      `[SyncMetrics] 操作: ${snapshot.summary.totalOperations}, ` +
      `成功: ${snapshot.summary.totalSuccess}, ` +
      `失败: ${snapshot.summary.totalError}, ` +
      `成功率: ${(snapshot.summary.successRate * 100).toFixed(1)}%, ` +
      `平均延迟: ${snapshot.summary.avgLatency.toFixed(1)}ms`,
    );
  }
}

// info 全局单例
export const syncMetrics = new SyncMetricsCollector();

// info 装饰器：自动记录指标
export function withMetrics<T>(
  operation: string,
  fn: (...args: unknown[]) => Promise<T>,
): (...args: unknown[]) => Promise<T> {
  return async (...args: unknown[]): Promise<T> => {
    const startTime = syncMetrics.recordStart(operation);
    try {
      const result = await fn(...args);
      syncMetrics.recordSuccess(operation, startTime);
      return result;
    } catch (error) {
      syncMetrics.recordError(operation, startTime);
      throw error;
    }
  };
}