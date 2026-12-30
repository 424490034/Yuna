/** 工具调度聚合摘要：按一轮内收集的样本汇总，不含原始参数或路径。 */
import type { ToolScheduleSample } from './toolScheduleTraceCore';

/** 一轮工具调度的聚合摘要 */
export interface ToolScheduleSummary {
  /** 本轮调度样本总数 */
  readonly calls: number;
  /** 成功完成数 */
  readonly completed: number;
  /** 失败数 */
  readonly failed: number;
  /** 未启动（取消）数 */
  readonly skipped: number;
  /** 曾经等待过更早调用的样本数 */
  readonly waitedCalls: number;
  /** 累计等待耗时（毫秒） */
  readonly totalWaitMs: number;
  /** 单次最大等待耗时（毫秒） */
  readonly maxWaitMs: number;
  /** 累计执行耗时（毫秒） */
  readonly totalExecMs: number;
}

/**
 * 将一轮调度样本聚合为摘要；空样本返回 undefined。
 * @param samples 本轮调度样本
 * @returns 聚合摘要或 undefined
 */
export function summarizeToolSchedules(
  samples: readonly ToolScheduleSample[],
): ToolScheduleSummary | undefined {
  if (samples.length === 0) return undefined;
  /** 聚合中的可变计数 */
  const summary = {
    calls: samples.length,
    completed: 0,
    failed: 0,
    skipped: 0,
    waitedCalls: 0,
    totalWaitMs: 0,
    maxWaitMs: 0,
    totalExecMs: 0,
  };
  for (const sample of samples) {
    summary[sample.status] += 1;
    if (sample.waitedFor.length > 0) summary.waitedCalls += 1;
    summary.totalWaitMs += sample.waitedMs;
    summary.maxWaitMs = Math.max(summary.maxWaitMs, sample.waitedMs);
    summary.totalExecMs += sample.execMs;
  }
  return summary;
}

/**
 * 将聚合摘要格式化为单行日志。
 * @param summary 聚合摘要
 * @returns 单行摘要文本
 */
export function formatToolScheduleSummary(summary: ToolScheduleSummary): string {
  return (
    `calls=${summary.calls} completed=${summary.completed} failed=${summary.failed} ` +
    `skipped=${summary.skipped} waitedCalls=${summary.waitedCalls} ` +
    `totalWaitMs=${summary.totalWaitMs} maxWaitMs=${summary.maxWaitMs} ` +
    `totalExecMs=${summary.totalExecMs}`
  );
}
