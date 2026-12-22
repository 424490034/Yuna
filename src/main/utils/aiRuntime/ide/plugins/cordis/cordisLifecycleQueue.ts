/**
 * cordisLifecycleQueue — 官方组合、插件启停、HMR 与配置更新共用的串行生命周期队列。
 *
 * 职责：
 *   1. 所有生命周期任务按提交顺序串行执行
 *   2. 队列内任务再次提交时直接内联执行，避免嵌套等待自身造成死锁
 *   3. 单任务卡死时按超时护栏放行队列，防止后续操作永久饿死
 */
import { AsyncLocalStorage } from 'node:async_hooks';

import { aiLogger } from '../../../../logger';
import { getSharedPluginState } from '../sharedPluginState';

/** 单任务超时护栏（毫秒） */
const LIFECYCLE_TASK_TIMEOUT_MS = 60_000;

/** 队列内重入任务集合（await 收敛时等待） */
interface LifecycleScope {
  /** 当前父任务派生的重入任务 */
  pending: Set<Promise<unknown>>;
}

/** 队列运行态（跨 chunk 共享单例） */
const queueState = getSharedPluginState('cordisLifecycleQueue.state', () => ({
  /** 串行链尾 Promise */
  chain: Promise.resolve() as Promise<unknown>,
  /** 当前异步上下文的重入任务集合（undefined 表示队列外） */
  scope: new AsyncLocalStorage<LifecycleScope>(),
}));

/**
 * 给单个任务加超时护栏（超时不取消原任务，仅放行队列并告警）
 *
 * @param name 任务名（诊断日志用）
 * @param task 待执行任务
 * @returns 任务结果
 */
function runWithTimeout<T>(name: string, task: () => Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      aiLogger.warn(
        `[cordis] lifecycle task "${name}" exceeded ${LIFECYCLE_TASK_TIMEOUT_MS}ms, releasing queue (original task may still be pending)`,
      );
      reject(new Error(`lifecycle task timeout: ${name}`));
    }, LIFECYCLE_TASK_TIMEOUT_MS);
  });
  return Promise.race([task(), timeout]).finally(() => {
    if (timer) {
      clearTimeout(timer);
    }
  });
}

/**
 * 在独立重入作用域内执行任务，并在任务结束后等待其派生的重入任务收敛
 *
 * @param name 任务名
 * @param task 待执行任务
 * @returns 任务结果
 */
function runInFreshScope<T>(name: string, task: () => Promise<T>): Promise<T> {
  const scope: LifecycleScope = { pending: new Set<Promise<unknown>>() };
  return queueState.scope.run(scope, async () => {
    const result = await runWithTimeout(name, task);
    // info 任务结束后仍等待其派生的重入任务收敛，避免队列提前放行后续任务
    while (scope.pending.size > 0) {
      await Promise.allSettled([...scope.pending]);
    }
    return result;
  });
}

/**
 * 提交生命周期任务；队列内重入时直接执行，普通调用进入全局串行链
 *
 * @param name 任务名
 * @param task 待执行任务
 * @returns 任务结果
 */
export function enqueueCordisLifecycle<T>(name: string, task: () => Promise<T>): Promise<T> {
  const currentScope = queueState.scope.getStore();
  if (currentScope) {
    const nested = runInFreshScope(name, task);
    currentScope.pending.add(nested);
    // info 派生 promise 仅做集合回收，不吞掉调用方原 promise 的拒绝
    void nested.then(
      () => currentScope.pending.delete(nested),
      () => currentScope.pending.delete(nested),
    );
    return nested;
  }
  const execute = (): Promise<T> => runInFreshScope(name, task);
  const run = queueState.chain.then(execute, execute);
  // info 队列自身吞掉结果与异常，仅用于排序；护栏保证队列 Promise 必然 settle
  queueState.chain = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

/**
 * 等待当前已提交的全部生命周期任务收敛
 */
export async function awaitCordisLifecycleSettled(): Promise<void> {
  const currentScope = queueState.scope.getStore();
  if (currentScope) {
    // info 队列内只等待当前任务派生的重入任务，不等待包含自身的全局链
    while (currentScope.pending.size > 0) {
      await Promise.allSettled([...currentScope.pending]);
    }
    return;
  }
  await queueState.chain.then(
    () => undefined,
    () => undefined,
  );
}
