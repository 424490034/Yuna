/** 工具调度观测样本与日志格式。 */
import type { ToolEffect } from './toolEffectCore';

/** 单次工具调度结束时的状态 */
export type ToolScheduleStatus = 'completed' | 'failed' | 'skipped';

/** 单次工具调度的观测样本（只含计数与耗时，不带原始参数） */
export interface ToolScheduleSample {
  /** 工具名 */
  readonly name: string;
  /** 本轮调用序号 */
  readonly seq: number;
  /** 本次调用副作用 */
  readonly effect: ToolEffect;
  /** 已知文件键数量 */
  readonly fileKeyCount: number;
  /** 等待过的更早调用工具名列表 */
  readonly waitedFor: readonly string[];
  /** 从进入调度到实际启动的等待毫秒数 */
  readonly waitedMs: number;
  /** 工具执行体耗时毫秒数 */
  readonly execMs: number;
  /** 结束状态 */
  readonly status: ToolScheduleStatus;
}

/**
 * 把调度样本格式化为单行调试日志。
 * @param sample 调度样本
 * @returns 不含原始参数与路径的单行文本
 */
export function formatToolScheduleSample(sample: ToolScheduleSample): string {
  const waitedBy = sample.waitedFor.length > 0 ? `(${sample.waitedFor.join(',')})` : '';
  return (
    `tool=${sample.name} seq=${sample.seq} effect=${sample.effect} ` +
    `files=${sample.fileKeyCount} waited=${sample.waitedFor.length}${waitedBy} ` +
    `waitMs=${sample.waitedMs} execMs=${sample.execMs} status=${sample.status}`
  );
}
