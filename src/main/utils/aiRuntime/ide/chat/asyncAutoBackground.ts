/**
 * 前台等待共享辅助（auto-background 语义）：
 * 阈值-超时等待预算 + 结算四方竞速（完成/阈值/中止/steer）。
 * 纯函数模块，无 Node/Electron 依赖，可直接单测。
 */

/**
 * 前台等待默认阈值：超过该时长仍未完成则自动转后台。
 * info 5 秒：前台阻塞会延迟一切后续消息处理（Super-agent 派工与路由尤甚），
 * info 超过 5 秒的工具调用交给后台作业，模型拿到 job id 继续往下走。
 */
export const DEFAULT_AUTO_BACKGROUND_THRESHOLD_MS = 5_000;

/** 手工 withResolvers 垫片（目标运行时未启用 ES2024 Promise.withResolvers） */
interface Deferred<T> {
  promise: Promise<T>;
  resolve: (value: T) => void;
}

/** 创建手工 resolve 的延迟 Promise（race 计时器/中止信号解锁用） */
function createDeferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

/**
 * 前台等待时长：受工具自身超时约束（减去小缓冲），
 * 避免临界点先转后台随即超时的抖动；threshold<=0 表示立即转后台。
 */
export function resolveAutoBackgroundWaitMs(
  thresholdMs: number,
  timeoutMs: number | undefined,
): number {
  if (thresholdMs <= 0) {
    return 0;
  }
  if (timeoutMs === undefined) {
    return thresholdMs;
  }
  const timeoutBufferMs = 1_000;
  return Math.max(0, Math.min(thresholdMs, timeoutMs - timeoutBufferMs));
}

/** raceJobSettlement 的非结算结局类型 */
export type JobWaitInterrupt =
  | { kind: 'running' }
  | { kind: 'steer' }
  | { kind: 'aborted' };

/**
 * 工作体结算与「阈值/调用方中止/steer 信号」四方竞速。
 * 工作体先完成则返回其结果；否则报告等待结束原因：
 * running=阈值已到（转后台）、steer=等待期收到用户消息、aborted=调用方取消。
 */
export async function raceJobSettlement<C>(
  completion: Promise<C>,
  thresholdMs: number,
  signal?: AbortSignal,
  steeringSignal?: AbortSignal,
): Promise<C | JobWaitInterrupt> {
  if (signal?.aborted) {
    return { kind: 'aborted' };
  }
  if (steeringSignal?.aborted) {
    return { kind: 'steer' };
  }
  // 可取消阈值计时器：裸 setTimeout 会在工作体先完成（或中止/steer 先胜出）后
  // 仍存活整个阈值时长，拖慢收口并累积定时器；用 deferred 由 finally 统一清理
  const threshold = createDeferred<{ kind: 'running' }>();
  const thresholdTimer = setTimeout(
    () => threshold.resolve({ kind: 'running' }),
    thresholdMs,
  );
  const aborted = createDeferred<{ kind: 'aborted' }>();
  const onAbort = (): void => aborted.resolve({ kind: 'aborted' });
  const steer = createDeferred<{ kind: 'steer' }>();
  const onSteer = (): void => steer.resolve({ kind: 'steer' });
  const waiters: Array<Promise<C | JobWaitInterrupt>> = [
    completion,
    threshold.promise,
  ];
  if (signal) {
    signal.addEventListener('abort', onAbort, { once: true });
    waiters.push(aborted.promise);
  }
  if (steeringSignal) {
    steeringSignal.addEventListener('abort', onSteer, { once: true });
    waiters.push(steer.promise);
  }
  try {
    return await Promise.race(waiters);
  } finally {
    clearTimeout(thresholdTimer);
    signal?.removeEventListener('abort', onAbort);
    steeringSignal?.removeEventListener('abort', onSteer);
  }
}
