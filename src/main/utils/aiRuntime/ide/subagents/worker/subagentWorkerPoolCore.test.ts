/**
 * subagentWorkerPoolCore 单测：并发上限、排队补位、空闲回收、崩溃清理、关闭语义。
 */

import {
  createSubagentWorkerPool,
  type SubagentWorkerHandle,
} from './subagentWorkerPoolCore';
import {
  SUBAGENT_WORKER_DEFAULT_IDLE_TIMEOUT_MS,
  type SubagentWorkerSettings,
} from './subagentWorkerSettingsCore';
import { WorkerRpcClosedError } from './workerRpcCore';

/** 可编排的假 worker（模拟真实句柄的退出与调用面） */
interface FakeWorker extends SubagentWorkerHandle {
  /** 触发退出（模拟崩溃） */
  crash(reason: string): void;
  /** 挂起指定方法的下一次调用，返回放行函数 */
  holdCall(method: string): () => void;
  /** 是否已终止 */
  readonly terminated: boolean;
}

/** 创建假 worker */
function createFakeWorker(id: string): FakeWorker {
  const exitHandlers = new Set<(reason: string) => void>();
  let dead = false;
  let terminated = false;
  let heldMethod: string | undefined;
  let heldGate: Promise<void> | undefined;
  let releaseHeld: (() => void) | undefined;
  let rejectHeld: ((error: Error) => void) | undefined;
  return {
    id,
    call<T>(method: string): Promise<T> {
      if (dead || terminated) {
        return Promise.reject(new WorkerRpcClosedError('worker 已退出'));
      }
      if (heldMethod === method && heldGate) {
        return heldGate.then(() => method as T);
      }
      if (method === 'ping') {
        return Promise.resolve('pong' as T);
      }
      return Promise.resolve(method as T);
    },
    notify: () => undefined,
    handle: () => undefined,
    unhandle: () => undefined,
    onEvent: () => () => undefined,
    onExit(handler) {
      exitHandlers.add(handler);
      return () => exitHandlers.delete(handler);
    },
    isHealthy: () => !dead && !terminated,
    crash(reason) {
      dead = true;
      for (const handler of [...exitHandlers]) {
        handler(reason);
      }
      exitHandlers.clear();
    },
    holdCall(method) {
      heldMethod = method;
      heldGate = new Promise<void>((resolve, reject) => {
        releaseHeld = resolve;
        rejectHeld = reject;
      });
      return () => {
        heldMethod = undefined;
        releaseHeld?.();
        releaseHeld = undefined;
        rejectHeld = undefined;
      };
    },
    terminate() {
      terminated = true;
      dead = true;
      rejectHeld?.(new WorkerRpcClosedError('worker 已终止'));
    },
    get terminated() {
      return terminated;
    },
  };
}

/** 设置构造 */
function settings(overrides?: Partial<SubagentWorkerSettings>): SubagentWorkerSettings {
  return {
    enabled: true,
    maxWorkers: 2,
    idleTimeoutMs: SUBAGENT_WORKER_DEFAULT_IDLE_TIMEOUT_MS,
    ...overrides,
  };
}

describe('createSubagentWorkerPool', () => {
  it('并发上限：超过 maxWorkers 的 acquire 排队，释放后补位', async () => {
    const created: FakeWorker[] = [];
    const pool = createSubagentWorkerPool({
      settings: settings(),
      createWorker: (id) => {
        const worker = createFakeWorker(id);
        created.push(worker);
        return worker;
      },
    });
    const first = await pool.acquire();
    const second = await pool.acquire();
    expect(pool.stats()).toMatchObject({ workers: 2, busy: 2, queued: 0 });
    let thirdResolved = false;
    const thirdPromise = pool.acquire().then((lease) => {
      thirdResolved = true;
      return lease;
    });
    await Promise.resolve();
    expect(thirdResolved).toBe(false);
    expect(pool.stats().queued).toBe(1);
    first.release();
    const third = await thirdPromise;
    expect(third.workerId).toBe(first.workerId);
    expect(pool.stats()).toMatchObject({ workers: 2, busy: 2, queued: 0 });
    second.release();
    third.release();
    await pool.shutdown();
  });

  it('创建上限：并发 acquire 不会超建 worker', async () => {
    let created = 0;
    const pool = createSubagentWorkerPool({
      settings: settings({ maxWorkers: 1 }),
      createWorker: (id) => {
        created += 1;
        return createFakeWorker(id);
      },
    });
    const first = await pool.acquire();
    const pending = pool.acquire();
    await Promise.resolve();
    expect(created).toBe(1);
    first.release();
    const second = await pending;
    expect(created).toBe(1);
    second.release();
    await pool.shutdown();
  });

  it('空闲回收：超过 idleTimeoutMs 后终止并从池中移除', async () => {
    jest.useFakeTimers();
    const workers: FakeWorker[] = [];
    const pool = createSubagentWorkerPool({
      settings: settings({ idleTimeoutMs: 1000 }),
      createWorker: (id) => {
        const worker = createFakeWorker(id);
        workers.push(worker);
        return worker;
      },
    });
    const lease = await pool.acquire();
    lease.release();
    expect(pool.stats()).toMatchObject({ workers: 1, idle: 1 });
    jest.advanceTimersByTime(1000);
    expect(workers[0].terminated).toBe(true);
    expect(pool.stats()).toMatchObject({ workers: 0, idle: 0 });
    await pool.shutdown();
    jest.useRealTimers();
  });

  it('崩溃清理：租约调用立即失败、onExit 收到原因、统计崩溃数', async () => {
    const workers: FakeWorker[] = [];
    const pool = createSubagentWorkerPool({
      settings: settings(),
      createWorker: (id) => {
        const worker = createFakeWorker(id);
        workers.push(worker);
        return worker;
      },
    });
    const lease = await pool.acquire();
    const reasons: string[] = [];
    lease.onExit((reason) => reasons.push(reason));
    workers[0].crash('worker 崩溃，code=1');
    expect(reasons).toEqual(['worker 崩溃，code=1']);
    await expect(lease.call('ping')).rejects.toBeInstanceOf(WorkerRpcClosedError);
    expect(pool.stats()).toMatchObject({ workers: 0, crashed: 1 });
    lease.release();
    await pool.shutdown();
  });

  it('关闭时拒绝全部等待者', async () => {
    const pool = createSubagentWorkerPool({
      settings: settings({ maxWorkers: 1 }),
      createWorker: (id) => createFakeWorker(id),
    });
    const lease = await pool.acquire();
    const queued = pool.acquire();
    await pool.shutdown('关闭');
    await expect(queued).rejects.toBeInstanceOf(WorkerRpcClosedError);
    expect(pool.stats().shutdown).toBe(true);
    lease.release();
    await expect(pool.acquire()).rejects.toBeInstanceOf(WorkerRpcClosedError);
  });

  it('关闭只终止空闲 worker：忙碌 worker 的在途调用可完成，归还后才终止', async () => {
    const workers: FakeWorker[] = [];
    const pool = createSubagentWorkerPool({
      settings: settings({ maxWorkers: 2 }),
      createWorker: (id) => {
        const worker = createFakeWorker(id);
        workers.push(worker);
        return worker;
      },
    });
    const busyLease = await pool.acquire();
    const idleLease = await pool.acquire();
    idleLease.release();
    const [busyWorker, idleWorker] = workers;
    const finishTurn = busyWorker.holdCall('runTurn');
    let completed = false;
    const inFlight = busyLease.call('runTurn').then(() => {
      completed = true;
    });
    void inFlight.catch(() => undefined);
    await pool.shutdown('设置已变更');
    expect(busyWorker.terminated).toBe(false);
    expect(idleWorker.terminated).toBe(true);
    finishTurn();
    await expect(inFlight).resolves.toBeUndefined();
    expect(completed).toBe(true);
    busyLease.release();
    await Promise.resolve();
    expect(busyWorker.terminated).toBe(true);
    expect(pool.stats().workers).toBe(0);
  });

  it('关闭时拒绝等待者，且忙碌 worker 归还后仍按关闭原因终止', async () => {
    const workers: FakeWorker[] = [];
    const pool = createSubagentWorkerPool({
      settings: settings({ maxWorkers: 1 }),
      createWorker: (id) => {
        const worker = createFakeWorker(id);
        workers.push(worker);
        return worker;
      },
    });
    const busyLease = await pool.acquire();
    const queued = pool.acquire();
    await pool.shutdown('关闭');
    await expect(queued).rejects.toBeInstanceOf(WorkerRpcClosedError);
    expect(workers[0].terminated).toBe(false);
    busyLease.release();
    await Promise.resolve();
    expect(workers[0].terminated).toBe(true);
  });

  it('禁用状态下 acquire 直接拒绝（调用方走原路径）', async () => {
    const pool = createSubagentWorkerPool({
      settings: settings({ enabled: false }),
      createWorker: (id) => createFakeWorker(id),
    });
    await expect(pool.acquire()).rejects.toBeInstanceOf(WorkerRpcClosedError);
    expect(pool.stats().enabled).toBe(false);
    await pool.shutdown();
  });

  it('acquire 超时：容量已满时按超时错误 reject，不悬挂', async () => {
    const pool = createSubagentWorkerPool({
      settings: settings({ maxWorkers: 1 }),
      acquireTimeoutMs: 50,
      createWorker: (id) => createFakeWorker(id),
    });
    const lease = await pool.acquire();
    await expect(pool.acquire()).rejects.toMatchObject({
      code: 'WORKER_ACQUIRE_TIMEOUT',
    });
    lease.release();
    await pool.shutdown();
  });

  it('不健康 worker 不复用：下次 acquire 创建新 worker', async () => {
    let healthy = true;
    const workers: FakeWorker[] = [];
    const pool = createSubagentWorkerPool({
      settings: settings({ maxWorkers: 2 }),
      createWorker: (id) => {
        const worker = createFakeWorker(id);
        worker.isHealthy = () => healthy;
        workers.push(worker);
        return worker;
      },
    });
    const first = await pool.acquire();
    healthy = false;
    first.release();
    const second = await pool.acquire();
    expect(second.workerId).not.toBe(first.workerId);
    expect(workers).toHaveLength(2);
    second.release();
    await pool.shutdown();
  });

  it('租约 terminate：终止 worker 并归还租约', async () => {
    const workers: FakeWorker[] = [];
    const pool = createSubagentWorkerPool({
      settings: settings(),
      createWorker: (id) => {
        const worker = createFakeWorker(id);
        workers.push(worker);
        return worker;
      },
    });
    const lease = await pool.acquire();
    await lease.terminate('卡死');
    expect(lease.released).toBe(true);
    expect(workers[0].terminated).toBe(true);
    expect(pool.stats().workers).toBe(0);
    await pool.shutdown();
  });

  it('100 次 spawn/cancel 后 busy+idle=workers、queued=0 且无租约泄漏', async () => {
    const workers: FakeWorker[] = [];
    const pool = createSubagentWorkerPool({
      settings: settings({ maxWorkers: 4, idleTimeoutMs: 60_000 }),
      createWorker: (id) => {
        const worker = createFakeWorker(id);
        workers.push(worker);
        return worker;
      },
    });
    for (let index = 0; index < 100; index += 1) {
      const lease = await pool.acquire();
      const busy = pool.stats();
      expect(busy.busy + busy.idle).toBe(busy.workers);
      expect(busy.queued).toBe(0);
      expect(busy.activeLeases).toBeGreaterThanOrEqual(1);
      // info 交替覆盖正常归还与取消终止两条路径
      if (index % 5 === 0) {
        await lease.terminate('压测取消');
      } else {
        lease.release();
      }
      const after = pool.stats();
      expect(after.busy + after.idle).toBe(after.workers);
      expect(after.queued).toBe(0);
      expect(after.activeLeases).toBe(0);
    }
    const final = pool.stats();
    expect(final.queued).toBe(0);
    expect(final.activeLeases).toBe(0);
    expect(final.reused).toBeGreaterThan(0);
    expect(final.reuseRate).toBeGreaterThan(0);
    expect(final.reuseRate).toBeLessThanOrEqual(1);
    expect(Number.isFinite(final.leaseWaitMsTotal)).toBe(true);
    expect(Number.isFinite(final.leaseWaitMsMax)).toBe(true);
    console.log(
      `[S6] 100 次 spawn/cancel：created=${final.created} reused=${final.reused} reuseRate=${final.reuseRate.toFixed(3)} ` +
        `queuedAcquires=${final.queuedAcquires} queueWaitMsTotal=${final.queueWaitMsTotal} queueWaitMsMax=${final.queueWaitMsMax} ` +
        `leaseWaitMsTotal=${final.leaseWaitMsTotal} leaseWaitMsMax=${final.leaseWaitMsMax} ` +
        `idleReclaimed=${final.idleReclaimed} healthFailures=${final.healthFailures} activeLeases=${final.activeLeases}`,
    );
    await pool.shutdown();
    expect(pool.stats()).toMatchObject({ workers: 0, busy: 0, idle: 0, queued: 0, activeLeases: 0 });
  });

  it('排队与租约等待指标：容量满时记录排队时长，归还后可读', async () => {
    const pool = createSubagentWorkerPool({
      settings: settings({ maxWorkers: 1, idleTimeoutMs: 60_000 }),
      createWorker: (id) => createFakeWorker(id),
    });
    const first = await pool.acquire();
    const queued = pool.acquire();
    // info 真实等待 30ms，确保排队时长可观测（非假定时器）
    await new Promise<void>((resolve) => setTimeout(resolve, 30));
    expect(pool.stats().queuedAcquires).toBe(1);
    first.release();
    const second = await queued;
    const stats = pool.stats();
    expect(stats.queued).toBe(0);
    expect(stats.queueWaitMsTotal).toBeGreaterThanOrEqual(20);
    expect(stats.queueWaitMsMax).toBeGreaterThanOrEqual(20);
    expect(stats.leaseWaitMsTotal).toBeGreaterThanOrEqual(stats.queueWaitMsTotal);
    expect(stats.leaseWaitMsMax).toBeGreaterThanOrEqual(stats.queueWaitMsMax);
    console.log(
      `[S6] 排队实测：queuedAcquires=${stats.queuedAcquires} queueWaitMsTotal=${stats.queueWaitMsTotal} queueWaitMsMax=${stats.queueWaitMsMax} leaseWaitMsTotal=${stats.leaseWaitMsTotal} leaseWaitMsMax=${stats.leaseWaitMsMax}`,
    );
    second.release();
    await pool.shutdown();
  });

  it('空闲回收与健康失败计数可读', async () => {
    jest.useFakeTimers();
    let healthy = true;
    const workers: FakeWorker[] = [];
    const pool = createSubagentWorkerPool({
      settings: settings({ maxWorkers: 2, idleTimeoutMs: 1000 }),
      createWorker: (id) => {
        const worker = createFakeWorker(id);
        worker.isHealthy = () => healthy;
        workers.push(worker);
        return worker;
      },
    });
    const first = await pool.acquire();
    healthy = false;
    first.release();
    const second = await pool.acquire();
    expect(pool.stats().healthFailures).toBe(1);
    second.release();
    jest.advanceTimersByTime(1000);
    expect(pool.stats().idleReclaimed).toBeGreaterThanOrEqual(1);
    console.log(
      `[S6] 健康/回收：healthFailures=${pool.stats().healthFailures} idleReclaimed=${pool.stats().idleReclaimed}`,
    );
    await pool.shutdown();
    jest.useRealTimers();
  });

  it('创建失败：acquire 收到错误且可重试', async () => {
    let attempt = 0;
    const pool = createSubagentWorkerPool({
      settings: settings({ maxWorkers: 1 }),
      createWorker: (id) => {
        attempt += 1;
        if (attempt === 1) {
          throw new Error('入口缺失');
        }
        return createFakeWorker(id);
      },
    });
    await expect(pool.acquire()).rejects.toThrow('入口缺失');
    const lease = await pool.acquire();
    expect(lease.workerId).toContain('subagent-worker');
    lease.release();
    await pool.shutdown();
  });
});
