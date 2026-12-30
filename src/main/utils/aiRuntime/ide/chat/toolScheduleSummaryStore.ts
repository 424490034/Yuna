/** 按会话线程暂存工具调度样本，并在轮末取出聚合摘要。 */
import type { ToolScheduleSample } from './toolScheduleTraceCore';
import {
  summarizeToolSchedules,
  type ToolScheduleSummary,
} from './toolScheduleSummaryCore';

/** 线程 id → 尚未汇总的调度样本 */
const samplesByThread = new Map<string, ToolScheduleSample[]>();

/**
 * 追加一条调度样本；每个线程最多保留最近 200 条，避免异常回合无限累积。
 * @param threadId 会话线程 id
 * @param sample 调度样本
 */
export function recordToolScheduleSample(
  threadId: string,
  sample: ToolScheduleSample,
): void {
  /** 当前线程的样本缓冲 */
  let samples = samplesByThread.get(threadId);
  if (!samples) {
    samples = [];
    samplesByThread.set(threadId, samples);
  }
  samples.push(sample);
  if (samples.length > 200) {
    samples.splice(0, samples.length - 200);
  }
}

/**
 * 取出并清空一个线程的调度样本，返回聚合摘要。
 * @param threadId 会话线程 id
 * @returns 聚合摘要；无样本时 undefined
 */
export function drainToolScheduleSummary(
  threadId: string,
): ToolScheduleSummary | undefined {
  const samples = samplesByThread.get(threadId);
  if (!samples || samples.length === 0) return undefined;
  samplesByThread.delete(threadId);
  return summarizeToolSchedules(samples);
}
