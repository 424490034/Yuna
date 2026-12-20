/**
 * toolExecuteTimeoutCore — 工具执行协作式超时纯核心。
 * 职责：把可配超时与外部取消融合为工具可观察的 deadline 信号，并映射 TOOL_TIMEOUT。
 * 仅纯逻辑，无 IO；不再放弃仍在运行的 Promise，调用方必须观察 signal 后收尾。
 */

import { deadline, timeoutOf } from '@deepseek-ai/dsh-timeout';
import { TOOL_TIMEOUT } from '@deepseek-ai/dsh-tool-call-timeout-policy';

export { TOOL_TIMEOUT } from '@deepseek-ai/dsh-tool-call-timeout-policy';

/** 默认工具执行超时（60s，与既有硬编码口径一致） */
export const DEFAULT_TOOL_EXECUTE_TIMEOUT_MS = 60_000;

/** 超时配置环境变量（毫秒；非法/非正数回退默认值） */
export const TOOL_EXECUTE_TIMEOUT_ENV_KEY = 'YUAN_TOOL_EXECUTE_TIMEOUT_MS';

/** 工具执行终态 */
export type ToolExecuteRaceOutcome<T> =
  | { kind: 'completed'; value: T }
  | { kind: 'timeout'; timeoutMs: number }
  | { kind: 'cancelled' }
  | { kind: 'failed'; error: unknown };

/**
 * 解析工具执行超时：显式入参优先，其次环境变量，最后默认 60s。
 * @param overrideMs 调用方显式指定（毫秒）
 * @returns 实际生效超时（恒 > 0）
 */
export function resolveToolExecuteTimeoutMs(overrideMs?: number): number {
  if (typeof overrideMs === 'number' && Number.isFinite(overrideMs) && overrideMs > 0) {
    return Math.trunc(overrideMs);
  }
  const rawEnv = Number(process.env[TOOL_EXECUTE_TIMEOUT_ENV_KEY]);
  if (Number.isFinite(rawEnv) && rawEnv > 0) {
    return Math.trunc(rawEnv);
  }
  return DEFAULT_TOOL_EXECUTE_TIMEOUT_MS;
}

/**
 * 以协作式 deadline 执行工具，等待工具观察 abort 后完成并返回四态结果。
 * @param args execute 执行函数（收到融合超时与外部取消的信号）/ timeoutMs 超时 / signal 外部取消
 * @returns 完成、超时、取消或失败终态
 */
export async function raceToolExecuteWithTimeout<T>(args: {
  execute: (signal: AbortSignal) => Promise<T>;
  timeoutMs?: number;
  signal?: AbortSignal;
}): Promise<ToolExecuteRaceOutcome<T>> {
  const timeoutMs = resolveToolExecuteTimeoutMs(args.timeoutMs);
  if (args.signal?.aborted) {
    return { kind: 'cancelled' };
  }
  const scope = deadline(args.signal, timeoutMs, TOOL_TIMEOUT);
  try {
    const value = await args.execute(scope.signal);
    const ownTimeout = timeoutOf(scope.signal, TOOL_TIMEOUT);
    if (ownTimeout) {
      return { kind: 'timeout', timeoutMs };
    }
    if (args.signal?.aborted) {
      return { kind: 'cancelled' };
    }
    return { kind: 'completed', value };
  } catch (error) {
    const ownTimeout = timeoutOf(scope.signal, TOOL_TIMEOUT);
    if (ownTimeout) {
      return { kind: 'timeout', timeoutMs };
    }
    if (args.signal?.aborted) {
      return { kind: 'cancelled' };
    }
    return { kind: 'failed', error };
  } finally {
    scope[Symbol.dispose]();
  }
}
