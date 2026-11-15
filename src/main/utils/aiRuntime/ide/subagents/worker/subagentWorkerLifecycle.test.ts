/**
 * subagentWorkerLifecycle 单测：计划成功后租约登记、失败降级不再回到 worker、终态释放清理降级。
 */

import type { SubagentWorkerLease } from './subagentWorkerPoolCore';

/** 假租约（记录方法调用与终止状态） */
interface FakeLease extends SubagentWorkerLease {
  /** 是否已终止 */
  readonly terminated: boolean;
  /** 调用过的方法名 */
  readonly calls: string[];
}

/** 可注入的假租约实例 */
let mockLease: FakeLease;

/** 创建假租约 */
function createFakeLease(): FakeLease {
  const calls: string[] = [];
  let terminated = false;
  let released = false;
  return {
    workerId: 'worker-1',
    calls,
    call<T>(method: string): Promise<T> {
      calls.push(method);
      if (method === 'planSpawn') {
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
    async terminate(reason?: string) {
      void reason;
      terminated = true;
    },
    release() {
      released = true;
    },
    get released() {
      return released;
    },
    get terminated() {
      return terminated;
    },
  };
}

/** 取消路径假租约（统计 terminate/release 次数，验证不双释放） */
interface CancelLease extends SubagentWorkerLease {
  /** 调用过的方法名 */
  readonly calls: string[];
  /** 是否已终止 */
  readonly terminated: boolean;
  /** terminate 调用次数 */
  readonly terminateCalls: number;
  /** release 调用次数 */
  readonly releaseCalls: number;
}

/** 创建取消路径假租约（可配置取消帧挂起/同步抛错） */
function createCancelLease(options: {
  cancelNeverResolves?: boolean;
  cancelThrowsSync?: boolean;
} = {}): CancelLease {
  const calls: string[] = [];
  let released = false;
  let terminateCalls = 0;
  let releaseCalls = 0;
  return {
    workerId: 'worker-cancel',
    calls,
    call<T>(method: string): Promise<T> {
      calls.push(method);
      if (method === 'planSpawn') {
        return Promise.resolve({ allowed: true, reason: 'ok' } as unknown as T);
      }
      if (method === 'planBudget') {
        return Promise.resolve(null as T);
      }
      if (method === 'cancelTurn') {
        if (options.cancelThrowsSync) {
          throw new Error('取消帧同步抛错');
        }
        if (options.cancelNeverResolves) {
          return new Promise<T>(() => undefined);
        }
        return Promise.resolve(undefined as T);
      }
      return Promise.resolve(undefined as T);
    },
    onEvent: () => () => undefined,
    handle: () => undefined,
    unhandle: () => undefined,
    onExit: () => () => undefined,
    async terminate() {
      terminateCalls += 1;
      // info 契约：terminate 终止后自动归还租约
      if (!released) {
        released = true;
        releaseCalls += 1;
      }
    },
    release() {
      if (!released) {
        released = true;
        releaseCalls += 1;
      }
    },
    get released() {
      return released;
    },
    get terminated() {
      return terminateCalls > 0;
    },
    get terminateCalls() {
      return terminateCalls;
    },
    get releaseCalls() {
      return releaseCalls;
    },
  };
}

jest.mock('./subagentWorkerHost', () => ({
  getSubagentWorkerPool: () => ({
    stats: () => ({ enabled: true }),
    acquire: () => Promise.resolve(mockLease),
    shutdown: () => Promise.resolve(),
  }),
  runSubagentTurnOnWorker: jest.fn(),
}));

import {
  countSubagentWorkerLeases,
  degradeSubagentWorkerTask,
  isSubagentWorkerTaskDegraded,
  openSubagentWorkerLease,
  releaseSubagentWorkerTask,
  runSubagentTurnViaWorker,
} from './subagentWorkerLifecycle';

/** 最小轮次请求（不会真正发起模型调用） */
const TURN_INPUT = {
  taskId: 'task-1',
  turnId: 'task-1',
  request: {
    messages: [{ role: 'user' as const, content: '测试' }],
    maxSteps: 1,
    model: {
      runtimeConfig: {
        providerKey: 'test',
        accountId: 'test',
        modelId: 'test',
        modelRef: 'test/test',
        baseUrl: 'https://example.invalid/v1',
        apiKey: 'sk-test',
        apiProtocol: 'openai-completions' as const,
        vendorId: 'test',
      },
      systemPrompt: '测试',
      toolDefinitions: [],
    },
  },
  bridge: { executeTool: async () => ({ output: '' }) },
};

describe('subagentWorkerLifecycle', () => {
  beforeEach(() => {
    mockLease = createFakeLease();
  });

  it('计划成功后登记租约', async () => {
    const plan = await openSubagentWorkerLease({
      taskId: 'task-1',
      spawn: { requested: 1 },
      maxSteps: 4,
    });
    expect(plan).toMatchObject({ status: 'worker', workerId: 'worker-1' });
    expect(countSubagentWorkerLeases()).toBe(1);
  });

  it('降级后不再把任务送回 worker，终态释放清空降级标记', async () => {
    await openSubagentWorkerLease({
      taskId: 'task-1',
      spawn: { requested: 1 },
      maxSteps: 4,
    });
    degradeSubagentWorkerTask('task-1', 'worker 卡死');
    expect(isSubagentWorkerTaskDegraded('task-1')).toBe(true);
    expect(mockLease.terminated).toBe(true);
    await expect(runSubagentTurnViaWorker(TURN_INPUT)).rejects.toMatchObject({
      code: 'WORKER_TASK_DEGRADED',
    });
    releaseSubagentWorkerTask('task-1', '任务终态');
    expect(isSubagentWorkerTaskDegraded('task-1')).toBe(false);
  });

  it('取消超时：仅终止一次并归还一次，不双释放也不泄漏租约', async () => {
    jest.useFakeTimers();
    const lease = createCancelLease({ cancelNeverResolves: true });
    mockLease = lease;
    await openSubagentWorkerLease({
      taskId: 'task-timeout',
      spawn: { requested: 1 },
      maxSteps: 4,
    });
    releaseSubagentWorkerTask('task-timeout', '任务结束');
    await jest.runAllTimersAsync();
    expect(lease.terminateCalls).toBe(1);
    expect(lease.releaseCalls).toBe(1);
    expect(countSubagentWorkerLeases()).toBe(0);
    jest.useRealTimers();
  });

  it('取消帧同步抛错：租约仍归还且不触发 terminate', async () => {
    const lease = createCancelLease({ cancelThrowsSync: true });
    mockLease = lease;
    await openSubagentWorkerLease({
      taskId: 'task-cancel-throw',
      spawn: { requested: 1 },
      maxSteps: 4,
    });
    releaseSubagentWorkerTask('task-cancel-throw', '任务结束');
    await new Promise<void>((resolve) => {
      setImmediate(resolve);
    });
    expect(lease.terminateCalls).toBe(0);
    expect(lease.releaseCalls).toBe(1);
    expect(countSubagentWorkerLeases()).toBe(0);
  });
});
