/**
 * perfSampling — 主进程性能采样点统一封装。
 *
 * 口径：
 * - 用 hrtime 高精度计时，成功后写入看门狗有界窗口，供 P95 阈值匹配；
 * - 任务抛错时不写样本并原样上抛，保持 RPC/LSP/索引主流程行为不变；
 * - 写样本自身异常会被吞掉，采样失败绝不影响主流程。
 */

import type { PerfMetricName, PerfThresholdEvaluation } from './perfWatchdogCore';
import { recordPerfSample } from './perfWatchdogRuntime';

/**
 * 记录一次已完成耗时（毫秒）。
 * @param metric 指标名
 * @param durationMs 耗时毫秒
 */
export function recordPerfDuration(
  metric: PerfMetricName,
  durationMs: number,
): PerfThresholdEvaluation | null {
  try {
    return recordPerfSample(metric, durationMs);
  } catch {
    return null;
  }
}

/**
 * 同步执行任务并在成功后采样。
 * @param metric 指标名
 * @param task 待计时任务
 */
export function samplePerfSync<T>(metric: PerfMetricName, task: () => T): T {
  const startedAt = process.hrtime.bigint();
  const result = task();
  recordPerfDuration(metric, Number(process.hrtime.bigint() - startedAt) / 1e6);
  return result;
}

/**
 * 异步执行任务并在成功后采样。
 * @param metric 指标名
 * @param task 待计时任务
 */
export async function samplePerfAsync<T>(
  metric: PerfMetricName,
  task: () => Promise<T>,
): Promise<T> {
  const startedAt = process.hrtime.bigint();
  const result = await task();
  recordPerfDuration(metric, Number(process.hrtime.bigint() - startedAt) / 1e6);
  return result;
}
