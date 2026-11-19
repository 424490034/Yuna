import type { EvalToolHandler, EvalToolHandlerContext } from './evalToolBridgeTypes';
import type { EvalConcurrencyGate, EvalGuardOutcome } from './evalToolRuntimeCore';
import { guardEvalTask } from './evalToolRuntimeCore';

// 处理函数输入，取消信号由执行器注入
export type EvalToolHandlerInput = Omit<EvalToolHandlerContext, 'signal'>;

// 执行参数
export interface EvalToolExecutionParams {
  // 并发闸门
  gate: EvalConcurrencyGate;
  // 处理函数
  handler: EvalToolHandler;
  // 处理输入
  input: EvalToolHandlerInput;
  // 剩余超时，0 表示不限制
  timeoutMs: () => number;
  // 外部取消信号
  signal?: AbortSignal;
}

// 执行处理函数，统一处理并发、超时与取消
export async function executeEvalToolHandler(
  params: EvalToolExecutionParams,
): Promise<EvalGuardOutcome<unknown>> {
  if (params.signal?.aborted) {
    return { kind: 'aborted' };
  }

  const acquired = await params.gate.acquire(params.signal);
  if (!acquired) {
    return { kind: 'aborted' };
  }

  // 内部取消控制器，用于在超时或取消时通知处理函数
  const controller = new AbortController();
  // 外部取消回调
  const onAbort = (): void => controller.abort();
  if (params.signal?.aborted) {
    controller.abort();
  } else {
    params.signal?.addEventListener('abort', onAbort, { once: true });
  }

  try {
    const remainingMs = params.timeoutMs();
    if (remainingMs === 0) {
      return { kind: 'timeout' };
    }
    const task = Promise.resolve().then(() =>
      params.handler({ ...params.input, signal: controller.signal }),
    );
    const outcome = await guardEvalTask(task, {
      timeoutMs: remainingMs,
      signal: params.signal,
    });
    if (outcome.kind === 'timeout' || outcome.kind === 'aborted') {
      controller.abort();
    }
    return outcome;
  } finally {
    params.signal?.removeEventListener('abort', onAbort);
    params.gate.release();
  }
}
