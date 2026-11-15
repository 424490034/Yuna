/**
 * subagentWorkerLifecycle 等待窗口单测：任务在租约等待期间结束时不得登记泄漏租约。
 */

import type { SubagentWorkerLease } from './subagentWorkerPoolCore';

/** 延迟 acquire 的解析函数（测试中手动触发） */
let mockResolveAcquire: (() => void) | undefined;

/** 当前 acquire 实现（测试可替换） */
let mockAcquireImpl: () => Promise<SubagentWorkerLease> = () =>
  Promise.reject(new Error('未设置 acquire 实现'));

/** 假租约统计 */
interface MockLeaseStats {
  /** terminate 调用次数 */
  terminateCalls: number;
  /** release 调用次数 */
  releaseCalls: number;
}

/** 创建假租约（可让计划调用挂起） */
function createMockLease(options: { planPending?: boolean } = {}): {
  lease: SubagentWorkerLease;
  stats: MockLeaseStats;
  resolvePlan: () => void;
} {
  const stats: MockLeaseStats = { terminateCalls: 0, releaseCalls: 0 };
  let released = false;
  let resolvePlan: (() => void) | undefined;
  const lease: SubagentWorkerLease = {
    workerId: 'worker-settled',
    call<T>(method: string): Promise<T> {
      if (method === 'planSpawn') {
        if (options.planPending) {
          return new Promise<T>((resolve) => {
            resolvePlan = () => resolve({ allowed: true, reason: 'ok' } as unknown as T);
          });
        }
        return Promise.resolve({ allowed: true, reason: 'ok' } as unknown as T);
      }
      if (method === 'planBudget') {
        return Promise.resolve(null as T);
      }
      return Promise.resolve(undefined as T);
    },
    onEvent: () => () => undefined,
    handle: () => undefined,
    unhandle: () => undefined,
    onExit: () => () => undefined,
    async terminate() {
      stats.terminateCalls += 1;
      if (!released) {
        released = true;
        stats.releaseCalls += 1;
      }
    },
    release() {
      if (!released) {
        released = true;
        stats.releaseCalls += 1;
      }
    },
    get released() {
      return released;
    },
  };
  return { lease, stats, resolvePlan: () => resolvePlan?.() };
}

jest.mock('./subagentWorkerHost', () => ({
  getSubagentWorkerPool: () => ({
    stats: () => ({ enabled: true }),
    acquire: () => mockAcquireImpl(),
    shutdown: () => Promise.resolve(),
  }),
  runSubagentTurnOnWorker: jest.fn(),
}));

import {
  countSubagentWorkerLeases,
  openSubagentWorkerLease,
  releaseSubagentWorkerTask,
} from './subagentWorkerLifecycle';

/** 等待一个宏任务让异步流程推进 */
function nextTick(): Promise<void> {
  return new Promise<void>((resolve) => {
    setTimeout(resolve, 0);
  });
}

describe('subagentWorkerLifecycle 等待窗口', () => {
  it('acquire 等待期间释放：终止租约且不登记，后续任务仍可获取', async () => {
    const waiting = createMockLease();
    mockAcquireImpl = () =>
      new Promise<SubagentWorkerLease>((resolve) => {
        mockResolveAcquire = () => resolve(waiting.lease);
      });

    const opening = openSubagentWorkerLease({
      taskId: 'task-acquire-wait',
      spawn: { requested: 1 },
      maxSteps: 4,
    });
    releaseSubagentWorkerTask('task-acquire-wait', '任务已停止');
    mockResolveAcquire?.();

    const plan = await opening;
    expect(plan.status).toBe('fallback');
    expect(waiting.stats.terminateCalls).toBe(1);
    expect(waiting.stats.releaseCalls).toBe(1);
    expect(countSubagentWorkerLeases()).toBe(0);

    const after = createMockLease();
    mockAcquireImpl = () => Promise.resolve(after.lease);
    const next = await openSubagentWorkerLease({
      taskId: 'task-after',
      spawn: { requested: 1 },
      maxSteps: 4,
    });
    expect(next.status).toBe('worker');
    expect(countSubagentWorkerLeases()).toBe(1);
    releaseSubagentWorkerTask('task-after', '任务终态');
  });

  it('计划计算等待期间释放：终止租约且不登记', async () => {
    const waiting = createMockLease({ planPending: true });
    mockAcquireImpl = () => Promise.resolve(waiting.lease);

    const opening = openSubagentWorkerLease({
      taskId: 'task-plan-wait',
      spawn: { requested: 1 },
      maxSteps: 4,
    });
    await nextTick();
    releaseSubagentWorkerTask('task-plan-wait', '任务已停止');
    waiting.resolvePlan();

    const plan = await opening;
    expect(plan.status).toBe('fallback');
    expect(waiting.stats.terminateCalls).toBe(1);
    expect(waiting.stats.releaseCalls).toBe(1);
    expect(countSubagentWorkerLeases()).toBe(0);
  });
});
