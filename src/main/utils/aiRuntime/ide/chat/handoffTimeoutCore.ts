/**
 * handoffTimeoutCore — handoff 生成墙钟超时与取消语义（纯编排，注入请求函数）
 *
 * 口径：
 * - 配置 `compaction.handoffTimeoutSeconds` 为正秒数时按其换算毫秒，0/缺省回落调用方默认超时；
 * - 超时中断底层请求并抛 `HandoffTimeoutError`，调用方按 failed 回落下一压缩方法；
 * - 调用方取消优先识别为压缩取消错误，不误判为超时失败。
 */

import { resolveHandoffTimeoutMs } from '../../prompt/compactionSettings';
import { CompactionAbortError } from './compactionAbortCore';

/** handoff 生成超时错误（区别于用户取消，供调用方按 failed 回落） */
export class HandoffTimeoutError extends Error {
  /** 生效的超时毫秒 */
  readonly timeoutMs: number;

  constructor(timeoutMs: number) {
    super(`handoff 生成超时（${timeoutMs}ms）`);
    this.name = 'HandoffTimeoutError';
    this.timeoutMs = timeoutMs;
  }
}

/**
 * 判定错误是否为 handoff 超时。
 * @param error 任意错误
 * @returns 是否超时
 */
export function isHandoffTimeout(error: unknown): boolean {
  return (
    error instanceof HandoffTimeoutError ||
    (error instanceof Error && error.name === 'HandoffTimeoutError')
  );
}

/** 归一为压缩取消错误（保留专用取消错误实例） */
function toCompactionAbort(reason: unknown): CompactionAbortError {
  return reason instanceof CompactionAbortError ? reason : new CompactionAbortError();
}

/** handoff 超时执行入参 */
export interface RunHandoffWithTimeoutInput<T> {
  /** 配置秒数（0/缺省回落 fallbackTimeoutMs） */
  configuredSeconds?: number;
  /** 调用方默认超时毫秒（0 表示不设限） */
  fallbackTimeoutMs: number;
  /** 调用方取消信号（用户中止） */
  signal?: AbortSignal;
  /** 实际请求函数（接收合并后的取消信号） */
  run: (signal: AbortSignal) => Promise<T>;
}

/**
 * 在墙钟超时约束下执行 handoff 生成请求。
 *
 * @param input 配置秒数 / 默认超时 / 调用方信号 / 请求函数
 * @returns 请求结果
 */
export async function runHandoffWithTimeout<T>(
  input: RunHandoffWithTimeoutInput<T>,
): Promise<T> {
  const caller = input.signal;
  // info 调用方已取消：零请求，直接归一为压缩取消
  if (caller?.aborted) {
    throw toCompactionAbort(caller.reason);
  }
  const configured = resolveHandoffTimeoutMs(input.configuredSeconds);
  const timeoutMs =
    configured > 0
      ? configured
      : Number.isFinite(input.fallbackTimeoutMs)
        ? Math.max(0, Math.floor(input.fallbackTimeoutMs))
        : 0;
  const controller = new AbortController();
  // info 调用方取消透传到内部控制器（保留原始取消原因）
  const forwardCaller = (): void => {
    if (!controller.signal.aborted) {
      controller.abort(caller?.reason);
    }
  };
  caller?.addEventListener('abort', forwardCaller, { once: true });
  let timedOut = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  if (timeoutMs > 0) {
    timer = setTimeout(() => {
      timedOut = true;
      if (!controller.signal.aborted) {
        controller.abort(new HandoffTimeoutError(timeoutMs));
      }
    }, timeoutMs);
  }
  try {
    return await input.run(controller.signal);
  } catch (error) {
    // info 用户取消优先：即使与超时同时发生也按取消语义上抛
    if (caller?.aborted) {
      throw toCompactionAbort(caller.reason);
    }
    if (timedOut) {
      throw isHandoffTimeout(error) ? error : new HandoffTimeoutError(timeoutMs);
    }
    throw error;
  } finally {
    if (timer !== undefined) {
      clearTimeout(timer);
    }
    caller?.removeEventListener('abort', forwardCaller);
  }
}
