/**
 * 钩子超时执行内核
 *
 * 口径：
 * - 超时不取消正在运行的处理器，但主流程立即继续，不等待其结果；
 * - 超时与异常都收敛为执行态，由调用方记录，不抛出给主流程；
 * - timeoutMs <= 0 表示关闭超时，仅等待处理器自身完成。
 */

import {
  DEFAULT_HOOK_TIMEOUT_MS,
  HookTimeoutSignal,
  type HookHandler,
  type HookPayload,
  type HookResult,
} from './hookResultCore';

/** 处理器执行结果 */
export interface HookHandlerOutcome {
  /** 执行状态 */
  status: 'ok' | 'error' | 'timeout';
  /** 处理器返回值 */
  value?: HookResult | void;
  /** 异常或超时说明 */
  message?: string;
  /** 耗时（毫秒） */
  durationMs: number;
}

/** 解析单条钩子的有效超时 */
export function resolveHookTimeoutMs(timeoutMs: number | undefined): number {
  if (typeof timeoutMs !== 'number' || !Number.isFinite(timeoutMs)) {
    return DEFAULT_HOOK_TIMEOUT_MS;
  }
  return timeoutMs;
}

/**
 * 在超时约束内执行处理器
 *
 * @param handler 处理器
 * @param payload 执行载荷
 * @param timeoutMs 超时（毫秒；<=0 关闭）
 * @returns 执行结果（异常与超时已收敛）
 */
export async function runHookHandlerWithTimeout(
  handler: HookHandler,
  payload: HookPayload,
  timeoutMs: number,
): Promise<HookHandlerOutcome> {
  const startedAt = Date.now();
  const handlerPromise = Promise.resolve().then(() => handler(payload));
  if (timeoutMs <= 0) {
    try {
      return { status: 'ok', value: await handlerPromise, durationMs: Date.now() - startedAt };
    } catch (error) {
      return {
        status: 'error',
        message: error instanceof Error ? error.message : String(error),
        durationMs: Date.now() - startedAt,
      };
    }
  }
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeoutPromise = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new HookTimeoutSignal()), timeoutMs);
  });
  try {
    const value = await Promise.race([handlerPromise, timeoutPromise]);
    return { status: 'ok', value, durationMs: Date.now() - startedAt };
  } catch (error) {
    if (error instanceof HookTimeoutSignal) {
      return {
        status: 'timeout',
        message: `执行超时（${timeoutMs}ms）`,
        durationMs: Date.now() - startedAt,
      };
    }
    return {
      status: 'error',
      message: error instanceof Error ? error.message : String(error),
      durationMs: Date.now() - startedAt,
    };
  } finally {
    if (timer) {
      clearTimeout(timer);
    }
  }
}
