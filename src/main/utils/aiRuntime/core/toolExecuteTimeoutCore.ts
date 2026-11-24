/**
 * toolExecuteTimeoutCore — 工具执行统一超时竞速纯核心（洋葱圈 Core 层）
 * 职责：为一次工具执行同时接入可配超时与外部取消信号，超时/取消时向工具下发 abort，
 * 并在结算后清理定时器与事件监听；保证「完成 / 超时 / 取消 / 失败」四态互斥。
 * 仅纯逻辑，无 IO。
 */

/** 默认工具执行超时（60s，与既有硬编码口径一致） */
export const DEFAULT_TOOL_EXECUTE_TIMEOUT_MS = 60_000;

/** 超时配置环境变量（毫秒；非法/非正数回退默认值） */
export const TOOL_EXECUTE_TIMEOUT_ENV_KEY = 'YUAN_TOOL_EXECUTE_TIMEOUT_MS';

/** 工具执行竞速终态 */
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
 * 工具执行与超时/取消竞速：
 * - 内部控制器同时承接定时器超时与外部取消，任一触发都会 abort，工具可据此收尾；
 * - 完成优先返回真实结果；未完成且已触发超时/取消时返回对应终态；
 * - 无论何种终态都清理定时器与外部 abort 监听，避免残留句柄。
 * @param args execute 执行函数（收到内部 abort 信号）/ timeoutMs 超时 / signal 外部取消
 * @returns 四态互斥的竞速结果
 */
export async function raceToolExecuteWithTimeout<T>(args: {
  execute: (signal: AbortSignal) => Promise<T>;
  timeoutMs?: number;
  signal?: AbortSignal;
}): Promise<ToolExecuteRaceOutcome<T>> {
  const timeoutMs = resolveToolExecuteTimeoutMs(args.timeoutMs);
  const controller = new AbortController();
  // info 外部取消/超时标记：用于在竞速后区分终态来源
  let timeoutFired = false;
  let cancelled = false;

  // info 外部取消信号联动：已中止立即登记取消，否则监听一次并清理
  const externalSignal = args.signal;
  const onExternalAbort = (): void => {
    cancelled = true;
    controller.abort();
  };
  if (externalSignal) {
    if (externalSignal.aborted) {
      cancelled = true;
      controller.abort();
    } else {
      externalSignal.addEventListener('abort', onExternalAbort, { once: true });
    }
  }

  // info 超时定时器：到点标记后 abort，unref 防阻止进程退出
  const timer = setTimeout(() => {
    timeoutFired = true;
    controller.abort();
  }, timeoutMs);
  (timer as { unref?: () => void }).unref?.();

  // info 中断信号：控制器被任一来源 abort 时结算
  const interrupt = new Promise<{ kind: 'interrupted' }>((resolve) => {
    if (controller.signal.aborted) {
      resolve({ kind: 'interrupted' });
      return;
    }
    controller.signal.addEventListener('abort', () => resolve({ kind: 'interrupted' }), {
      once: true,
    });
  });

  // info 执行结果：同步抛错也转为失败终态，避免逃逸出竞速
  const execution = Promise.resolve()
    .then(() => args.execute(controller.signal))
    .then(
      (value): ToolExecuteRaceOutcome<T> => ({ kind: 'completed', value }),
      (error): ToolExecuteRaceOutcome<T> => ({ kind: 'failed', error }),
    );

  try {
    const winner = await Promise.race([execution, interrupt]);
    if (winner.kind === 'completed') {
      return winner;
    }
    // info 执行失败时若已由超时/取消触发 abort，则终态归因到超时/取消
    if (timeoutFired) {
      return { kind: 'timeout', timeoutMs };
    }
    if (cancelled) {
      return { kind: 'cancelled' };
    }
    if (winner.kind === 'failed') {
      return winner;
    }
    return { kind: 'failed', error: new Error('工具执行被中断') };
  } finally {
    clearTimeout(timer);
    if (externalSignal) {
      externalSignal.removeEventListener('abort', onExternalAbort);
    }
  }
}
