// 并发闸门
export interface EvalConcurrencyGate {
  // 申请一个执行名额，取消时返回 false
  acquire: (signal?: AbortSignal) => Promise<boolean>;
  // 释放一个执行名额
  release: () => void;
}

// 排队中的等待者
interface EvalGateWaiter {
  // 唤醒回调
  resolve: (acquired: boolean) => void;
  // 取消信号
  signal?: AbortSignal;
  // 取消监听
  onAbort?: () => void;
}

// 创建并发闸门，保证同时执行的调用不超过上限
export function createEvalConcurrencyGate(limit: number): EvalConcurrencyGate {
  // 实际并发上限
  const max = Math.max(1, Math.floor(limit));
  // 当前执行中的数量
  let active = 0;
  // 等待队列
  const waiters: EvalGateWaiter[] = [];

  // 释放名额并唤醒下一个等待者
  const release = (): void => {
    active = Math.max(0, active - 1);
    while (waiters.length > 0) {
      const waiter = waiters.shift();
      if (!waiter) {
        return;
      }
      if (waiter.onAbort) {
        waiter.signal?.removeEventListener('abort', waiter.onAbort);
      }
      if (waiter.signal?.aborted) {
        waiter.resolve(false);
        continue;
      }
      active += 1;
      waiter.resolve(true);
      return;
    }
  };

  // 申请名额，取消信号可中断排队
  const acquire = (signal?: AbortSignal): Promise<boolean> => {
    if (signal?.aborted) {
      return Promise.resolve(false);
    }
    if (active < max) {
      active += 1;
      return Promise.resolve(true);
    }
    return new Promise<boolean>((resolve) => {
      const waiter: EvalGateWaiter = { resolve, signal };
      if (signal) {
        waiter.onAbort = () => {
          const index = waiters.indexOf(waiter);
          if (index >= 0) {
            waiters.splice(index, 1);
          }
          resolve(false);
        };
        signal.addEventListener('abort', waiter.onAbort, { once: true });
      }
      waiters.push(waiter);
    });
  };

  return { acquire, release };
}

// 守护任务结果
export type EvalGuardOutcome<T> =
  | { kind: 'value'; value: T }
  | { kind: 'error'; error: unknown }
  | { kind: 'timeout' }
  | { kind: 'aborted' };

// 守护任务在超时或取消前完成
export function guardEvalTask<T>(
  task: Promise<T>,
  options: { timeoutMs: number; signal?: AbortSignal },
): Promise<EvalGuardOutcome<T>> {
  return new Promise<EvalGuardOutcome<T>>((resolve) => {
    // 是否已经结束
    let settled = false;
    // 超时定时器
    let timer: NodeJS.Timeout | null = null;

    // 结束等待并清理资源
    const finish = (outcome: EvalGuardOutcome<T>): void => {
      if (settled) {
        return;
      }
      settled = true;
      if (timer) {
        clearTimeout(timer);
      }
      options.signal?.removeEventListener('abort', onAbort);
      resolve(outcome);
    };

    // 外部取消回调
    const onAbort = (): void => finish({ kind: 'aborted' });

    if (options.signal?.aborted) {
      finish({ kind: 'aborted' });
      return;
    }
    options.signal?.addEventListener('abort', onAbort, { once: true });
    if (Number.isFinite(options.timeoutMs)) {
      timer = setTimeout(
        () => finish({ kind: 'timeout' }),
        Math.max(0, options.timeoutMs),
      );
    }
    task.then(
      (value) => finish({ kind: 'value', value }),
      (error) => finish({ kind: 'error', error }),
    );
  });
}
