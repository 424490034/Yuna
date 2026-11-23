// info 知识库任务队列隔离与维护测试
// info 覆盖：跨知识库公平调度、100/1000 批量任务、取消传播、心跳恢复、有界裁剪

// info jsdom 环境可能缺少 setImmediate，先兜底（调度器依赖它合并泵送）
if (typeof setImmediate === 'undefined') {
  (globalThis as Record<string, unknown>).setImmediate = (
    fn: (...args: unknown[]) => void,
    ...args: unknown[]
  ) => setTimeout(fn, 0, ...args);
}

// info mock electron
jest.mock('electron', () => ({
  app: {
    getPath: jest.fn(() => '/tmp/test-user-data'),
  },
}));

// info mock fs（避免写盘）
jest.mock('fs', () => {
  const actualFs = jest.requireActual('fs');
  return {
    ...actualFs,
    mkdirSync: jest.fn(),
  };
});

// info mock logger
jest.mock('../../../../logger', () => ({
  aiLogger: {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
  },
}));

// info mock 任务处理器：各用例自行注入实现
jest.mock('../JobHandlers', () => ({
  handleReindexJob: jest.fn(),
  handleReindexItemJob: jest.fn(),
  handleDeleteItemJob: jest.fn(),
  handleAddItemJob: jest.fn(),
  handleScanJob: jest.fn(),
}));

// info mock better-sqlite3：复用共享内存替身
jest.mock('better-sqlite3', () => {
  const { createFakeJobDatabase } = jest.requireActual(
    './helpers/fakeKnowledgeDb',
  );
  return jest.fn().mockImplementation(() => createFakeJobDatabase());
});

import { jobManager } from '../JobManager';
import { jobStore } from '../JobStore';
import {
  handleAddItemJob,
  handleDeleteItemJob,
  handleReindexItemJob,
  handleReindexJob,
  handleScanJob,
} from '../JobHandlers';
import {
  JOB_HEARTBEAT_TIMEOUT_MS,
  JOB_RETENTION_MS,
  type Job,
} from '../JobTypes';
import {
  getFakeJobDatabase,
  type FakeJobDatabase,
} from './helpers/fakeKnowledgeDb';

// info 轮询等待条件成立
async function waitFor(cond: () => boolean, timeoutMs = 5000): Promise<void> {
  const start = Date.now();
  while (!cond()) {
    if (Date.now() - start > timeoutMs) {
      throw new Error('waitFor 超时：条件未在限时内成立');
    }
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

// info 简单延时
function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// info 可控延迟对象
interface Deferred {
  promise: Promise<void>;
  resolve: () => void;
}

// info 创建可控延迟对象
function createDeferred(): Deferred {
  let resolve: () => void = () => undefined;
  const promise = new Promise<void>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

// info 每个用例重置处理器实现为立即成功
function resetHandlersToSuccess(): void {
  const handlers = [
    handleReindexJob,
    handleReindexItemJob,
    handleDeleteItemJob,
    handleAddItemJob,
    handleScanJob,
  ];
  for (const handler of handlers) {
    (handler as jest.Mock).mockReset();
    (handler as jest.Mock).mockResolvedValue(undefined);
  }
}

// info 断言任务终态
function isTerminal(job: Job | undefined): boolean {
  if (!job) return false;
  return (
    job.status === 'completed' ||
    job.status === 'failed' ||
    job.status === 'cancelled'
  );
}

let fakeDb: FakeJobDatabase;

describe('知识库任务队列隔离与维护', () => {
  beforeEach(() => {
    fakeDb = getFakeJobDatabase();
    fakeDb.reset();
    jest.clearAllMocks();
    resetHandlersToSuccess();
  });

  afterEach(() => {
    jobManager.stopProcessing();
  });

  // info 跨知识库隔离：单库长任务与深队列不得占满全部槽位阻塞其他库
  test('长任务不阻塞其他知识库通道', async () => {
    const deferreds = new Map<string, Deferred>();
    const startedOrder: string[] = [];
    let aLongRunningWhenBStarted = false;

    (handleAddItemJob as jest.Mock).mockImplementation((job: Job) => {
      startedOrder.push(job.id);
      if (job.baseId === 1) {
        const deferred = createDeferred();
        deferreds.set(job.id, deferred);
        return deferred.promise;
      }
      aLongRunningWhenBStarted =
        jobStore.getJobById(startedOrder[0])?.status === 'running';
      return Promise.resolve();
    });

    jobManager.startProcessing();

    const a1 = await jobManager.enqueueJob('add-item', 1, 'a1', 'fair-a1');
    await waitFor(() => jobStore.getJobById(a1.id)?.status === 'running');

    // info 同库再排两条，随后另一库入队一条
    const a2 = await jobManager.enqueueJob('add-item', 1, 'a2', 'fair-a2');
    const a3 = await jobManager.enqueueJob('add-item', 1, 'a3', 'fair-a3');
    const b1 = await jobManager.enqueueJob('add-item', 2, 'b1', 'fair-b1');

    await waitFor(() => jobStore.getJobById(b1.id)?.status === 'completed');

    // info B 启动时 A 的长任务仍在运行
    expect(aLongRunningWhenBStarted).toBe(true);
    expect(jobStore.getJobById(a1.id)?.status).toBe('running');
    // info B 完成后 A 的第三条才补位，证明未被 A 的深队列队头阻塞
    await waitFor(() => jobStore.getJobById(a3.id)?.status === 'running');
    expect(startedOrder.indexOf(b1.id)).toBeLessThan(
      startedOrder.indexOf(a3.id),
    );

    // info 释放长任务并等待全部收尾
    for (const deferred of deferreds.values()) {
      deferred.resolve();
    }
    await waitFor(
      () =>
        [a1, a2, a3, b1].every((job) =>
          isTerminal(jobStore.getJobById(job.id)),
        ),
      8000,
    );
  });

  // info 批量任务：100 与 1000 个任务都必须全部完成且不残留待处理
  test.each([100, 1000])('批量 %i 个任务全部执行完成', async (count) => {
    jobManager.startProcessing();

    const jobs: Job[] = [];
    for (let index = 0; index < count; index++) {
      const job = await jobManager.enqueueJob(
        'add-item',
        (index % 5) + 1,
        `item-${index}`,
        `bulk-${count}-${index}`,
      );
      jobs.push(job);
    }

    await waitFor(
      () =>
        jobs.every((job) => isTerminal(jobStore.getJobById(job.id))),
      60000,
    );

    const stats = jobManager.getQueueStats();
    expect(stats.completed).toBe(count);
    expect(stats.pending).toBe(0);
    expect(stats.running).toBe(0);
    expect(stats.failed).toBe(0);
    expect(stats.cancelled).toBe(0);
  }, 90000);

  // info 优先队列：同通道内清理类任务优先于全量重建
  test('同通道优先执行高优先级任务', async () => {
    const order: string[] = [];
    (handleDeleteItemJob as jest.Mock).mockImplementation(async () => {
      order.push('delete-item');
    });
    (handleReindexJob as jest.Mock).mockImplementation(async () => {
      order.push('reindex');
    });

    const reindexJob = await jobManager.enqueueJob(
      'reindex',
      1,
      undefined,
      'priority-reindex',
    );
    const deleteJob = await jobManager.enqueueJob(
      'delete-item',
      1,
      'priority-item',
      'priority-delete',
    );

    jobManager.startProcessing();
    await waitFor(
      () =>
        isTerminal(jobStore.getJobById(reindexJob.id)) &&
        isTerminal(jobStore.getJobById(deleteJob.id)),
      5000,
    );

    expect(order).toEqual(['delete-item', 'reindex']);
  });

  // info 取消传播：待处理立即取消且永不执行
  test('取消待处理任务后不再执行', async () => {
    const job = await jobManager.enqueueJob(
      'add-item',
      1,
      'cancel-pending-item',
      'cancel-pending',
    );

    expect(jobManager.cancelJob(job.id)).toBe(true);
    expect(jobStore.getJobById(job.id)?.status).toBe('cancelled');

    jobManager.startProcessing();
    await delay(150);

    expect(handleAddItemJob).not.toHaveBeenCalled();
    // info 终态任务不可重复取消
    expect(jobManager.cancelJob(job.id)).toBe(false);
  });

  // info 取消传播：运行中任务不会落为完成态
  test('取消运行中任务不会被覆盖为完成', async () => {
    const deferred = createDeferred();
    (handleAddItemJob as jest.Mock).mockImplementation(() => deferred.promise);

    jobManager.startProcessing();
    const job = await jobManager.enqueueJob(
      'add-item',
      1,
      'cancel-running-item',
      'cancel-running',
    );
    await waitFor(() => jobStore.getJobById(job.id)?.status === 'running');

    expect(jobManager.cancelJob(job.id)).toBe(true);
    expect(jobStore.getJobById(job.id)?.status).toBe('cancelled');

    deferred.resolve();
    await delay(100);

    expect(jobStore.getJobById(job.id)?.status).toBe('cancelled');
    expect(jobManager.getQueueStats().completed).toBe(0);
  });

  // info 取消传播：处理器在阶段边界通过 throwIfCancelled 主动中止
  test('处理器阶段边界收到取消传播', async () => {
    const deferred = createDeferred();
    (handleAddItemJob as jest.Mock).mockImplementation(async (job: Job) => {
      await deferred.promise;
      jobManager.throwIfCancelled(job.id);
    });

    jobManager.startProcessing();
    const job = await jobManager.enqueueJob(
      'add-item',
      1,
      'cancel-propagate-item',
      'cancel-propagate',
    );
    await waitFor(() => jobStore.getJobById(job.id)?.status === 'running');

    expect(jobManager.cancelJob(job.id)).toBe(true);
    deferred.resolve();

    await waitFor(() => jobStore.getJobById(job.id)?.status === 'cancelled');
    expect(jobStore.getJobById(job.id)?.error).toContain('取消');
  });

  // info 心跳：管理器定时刷新运行中任务 updated_at
  test('心跳刷新运行中任务时间戳', async () => {
    const deferred = createDeferred();
    (handleAddItemJob as jest.Mock).mockImplementation(() => deferred.promise);

    jobManager.startProcessing();
    const job = await jobManager.enqueueJob(
      'add-item',
      1,
      'heartbeat-item',
      'heartbeat',
    );
    await waitFor(() => jobStore.getJobById(job.id)?.status === 'running');

    const before = jobStore.getJobById(job.id)?.updatedAt ?? 0;
    const beatAt = before + 5000;
    const touched = jobManager.heartbeatRunningJobs(beatAt);

    expect(touched).toBe(1);
    expect(jobStore.getJobById(job.id)?.updatedAt).toBe(beatAt);

    deferred.resolve();
    await waitFor(() => jobStore.getJobById(job.id)?.status === 'completed');
  });

  // info 启动恢复：心跳新鲜续跑，心跳超时放弃复活
  test('启动恢复按心跳阈值复活或失活', async () => {
    const now = Date.now();
    const stale = jobStore.createJob(
      'reindex-item',
      1,
      'stale-item',
      undefined,
      'stale-running',
    );
    jobStore.updateJobStatus(stale.id, 'running', {
      startedAt: now - JOB_HEARTBEAT_TIMEOUT_MS * 4,
    });
    fakeDb.patch(stale.id, {
      updated_at: now - JOB_HEARTBEAT_TIMEOUT_MS * 4,
    });

    const fresh = jobStore.createJob(
      'reindex-item',
      1,
      'fresh-item',
      undefined,
      'fresh-running',
    );
    jobStore.updateJobStatus(fresh.id, 'running', {
      startedAt: now - 1000,
    });
    fakeDb.patch(fresh.id, { updated_at: now - 1000 });

    await jobManager.recoverJobs();

    const staleStored = jobStore.getJobById(stale.id);
    expect(staleStored?.status).toBe('failed');
    expect(staleStored?.error).toContain('心跳超时');

    const freshStored = jobStore.getJobById(fresh.id);
    expect(freshStored?.status).toBe('pending');
    expect(freshStored?.progress).toBe(0);

    // info 复活的待处理任务能被调度执行到完成
    jobManager.startProcessing();
    await waitFor(
      () => jobStore.getJobById(fresh.id)?.status === 'completed',
      5000,
    );
    expect(jobStore.getJobById(stale.id)?.status).toBe('failed');
  });

  // info 有界裁剪：超期终态删除、超上限淘汰、待处理与运行中不受影响
  test('有界裁剪删除超期与超限终态并保留活跃任务', () => {
    const now = Date.now();

    for (let index = 0; index < 10; index++) {
      fakeDb.insertRaw({
        id: `old-${index}`,
        type: 'reindex',
        status: 'completed',
        base_id: 1,
        created_at: now - JOB_RETENTION_MS * 2 - index,
        updated_at: now - JOB_RETENTION_MS * 2 - index,
        completed_at: now - JOB_RETENTION_MS * 2 - index,
      });
    }

    for (let index = 0; index < 10; index++) {
      fakeDb.insertRaw({
        id: `recent-${index}`,
        type: 'reindex',
        status: 'completed',
        base_id: 1,
        created_at: now - 1000 - index * 1000,
        updated_at: now - 1000 - index * 1000,
        completed_at: now - 1000 - index * 1000,
      });
    }

    fakeDb.insertRaw({
      id: 'pending-keep',
      type: 'add-item',
      status: 'pending',
      base_id: 2,
      created_at: now,
      updated_at: now,
    });
    fakeDb.insertRaw({
      id: 'running-keep',
      type: 'add-item',
      status: 'running',
      base_id: 3,
      started_at: now - 1000,
      created_at: now - 1000,
      updated_at: now - 1000,
    });
    fakeDb.insertRaw({
      id: 'running-stale',
      type: 'add-item',
      status: 'running',
      base_id: 4,
      started_at: now - JOB_HEARTBEAT_TIMEOUT_MS * 4,
      created_at: now - JOB_HEARTBEAT_TIMEOUT_MS * 4,
      updated_at: now - JOB_HEARTBEAT_TIMEOUT_MS * 4,
    });

    const result = jobManager.runMaintenance({
      now,
      retentionMs: JOB_RETENTION_MS,
      maxTerminalRows: 5,
      heartbeatTimeoutMs: JOB_HEARTBEAT_TIMEOUT_MS,
    });

    // info 超期终态全部删除，剩余终态（含刚判失活的运行任务）收敛到上限
    expect(result.deletedByAge).toBe(10);
    expect(result.deletedByLimit).toBe(6);
    expect(fakeDb.find('old-0')).toBeUndefined();
    expect(fakeDb.find('recent-0')).toBeDefined();
    expect(fakeDb.find('recent-5')).toBeUndefined();

    // info 活跃任务不被裁剪，失活运行任务被判定失败
    expect(fakeDb.find('pending-keep')?.status).toBe('pending');
    expect(fakeDb.find('running-keep')?.status).toBe('running');
    expect(fakeDb.find('running-stale')?.status).toBe('failed');
    expect(result.failedStaleRunning).toBe(1);

    const stats = jobManager.getQueueStats();
    expect(stats.pending).toBe(1);
    expect(stats.running).toBe(1);
    expect(stats.completed).toBe(4);
    expect(stats.failed).toBe(1);
  });
});
