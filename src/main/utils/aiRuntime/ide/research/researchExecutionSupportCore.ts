/**
 * Research 执行辅助：暂停轮询、控制层停止判定、命令展示与状态持久化。
 */

import { saveResearchState } from './researchStorageCore';
import type {
  ResearchExecutionControl,
  ResearchExecutionOptions,
  ResearchExecutionStep,
} from './researchExecutionTypes';
import type { ResearchState, ResearchStopReason } from './researchTypes';

/** 暂停轮询默认间隔（毫秒） */
const DEFAULT_PAUSE_POLL_MS = 25;

/** 暂停轮询最大间隔（毫秒） */
const MAX_PAUSE_POLL_MS = 1_000;

/** 暂停轮询输入 */
export interface PauseWaitInput {
  /** 执行控制 */
  control?: ResearchExecutionControl;
  /** 可注入时钟 */
  now: () => number;
  /** 起始时间 */
  startedAt: number;
  /** 最大运行时长 */
  maxDurationMs: number;
}

/**
 * 等待一段延迟。
 * @param ms 延迟毫秒数
 * @returns 延迟完成
 */
export function delay(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

/**
 * 将可选正数收敛为整数。
 * @param value 原始值
 * @param fallback 缺省值
 * @param hardMax 硬上限
 * @returns 收敛后的正数
 */
export function positiveInt(value: number | undefined, fallback: number, hardMax: number): number {
  if (value === undefined || !Number.isFinite(value) || value <= 0) {
    return fallback;
  }
  return Math.min(hardMax, Math.max(1, Math.floor(value)));
}

/**
 * 生成展示用命令行。
 * @param step 执行步骤
 * @returns 命令行文本
 */
export function formatCommand(step: ResearchExecutionStep): string {
  /** 参数列表 */
  const args = step.args ?? [];
  return args.length > 0 ? `${step.command} ${args.join(' ')}` : step.command;
}

/**
 * 保存当前状态。
 * @param options 执行选项
 * @param state 状态快照
 */
export function persistState(options: ResearchExecutionOptions, state: ResearchState): void {
  if (options.storage) {
    saveResearchState(options.storage, state);
  }
}

/**
 * 暂停时轮询等待，返回导致中断的停止原因。
 * @param input 暂停轮询输入
 * @returns 停止原因（恢复时为 null）
 */
export async function waitForResume(input: PauseWaitInput): Promise<ResearchStopReason | null> {
  const { control, now, startedAt, maxDurationMs } = input;
  if (!control?.isPaused) {
    return null;
  }
  /** 轮询间隔 */
  const pollMs = positiveInt(control.pausePollMs, DEFAULT_PAUSE_POLL_MS, MAX_PAUSE_POLL_MS);
  while (control.isPaused()) {
    if (control.signal?.aborted || control.shouldCancel?.()) {
      return 'cancelled';
    }
    if (control.shouldStop?.()) {
      return control.stopReason?.() ?? 'cancelled';
    }
    if (now() - startedAt >= maxDurationMs) {
      return 'duration-limit';
    }
    await delay(pollMs);
  }
  return null;
}

/**
 * 解析控制层停止原因。
 * @param control 执行控制
 * @returns 停止原因（未请求停止时为 null）
 */
export function resolveControlStop(control: ResearchExecutionControl | undefined): ResearchStopReason | null {
  if (!control) {
    return null;
  }
  if (control.signal?.aborted || control.shouldCancel?.()) {
    return 'cancelled';
  }
  if (control.shouldStop?.()) {
    return control.stopReason?.() ?? 'cancelled';
  }
  return null;
}
