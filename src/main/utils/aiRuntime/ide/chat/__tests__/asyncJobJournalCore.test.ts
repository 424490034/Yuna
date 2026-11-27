/**
 * 后台任务日志与恢复单测
 */
import { createAsyncJobJournal, type AsyncJobJournalStorage } from '../asyncJobJournalCore';
import { IdeAsyncJobManagerCore } from '../asyncJobManagerCore';

/** 内存存储 */
function createMemoryStorage(): {
  storage: AsyncJobJournalStorage;
  text: () => string | null;
} {
  let stored: string | null = null;
  return {
    storage: {
      read: async () => stored,
      write: async (text) => {
        stored = text;
      },
    },
    text: () => stored,
  };
}

/** 等待异步落盘完成 */
function flush(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

describe('后台任务日志', () => {
  it('记录开始并保持运行态', async () => {
    const { storage } = createMemoryStorage();
    const journal = createAsyncJobJournal(storage);
    journal.start({ id: 'j1', threadId: 't1', type: 'bash', label: 'npm test', createdAt: 1000 });
    await flush();
    const records = await journal.list();
    expect(records).toHaveLength(1);
    expect(records[0]).toMatchObject({ id: 'j1', status: 'running', label: 'npm test' });
  });

  it('心跳刷新时间戳', async () => {
    const { storage } = createMemoryStorage();
    const journal = createAsyncJobJournal(storage);
    journal.start({ id: 'j1', threadId: 't1', type: 'bash', label: 'x', createdAt: 1000 });
    journal.heartbeat(['j1'], 5000);
    await flush();
    expect((await journal.list())[0].lastHeartbeatAt).toBe(5000);
  });

  it('结算写入状态与结束时间', async () => {
    const { storage } = createMemoryStorage();
    const journal = createAsyncJobJournal(storage);
    journal.start({ id: 'j1', threadId: 't1', type: 'bash', label: 'x', createdAt: 1000 });
    journal.settle('j1', 'failed', 6000);
    await flush();
    expect((await journal.list())[0]).toMatchObject({ status: 'failed', endedAt: 6000 });
    expect(await journal.active()).toEqual([]);
  });

  it('同一存储重建后仍可读取', async () => {
    const { storage } = createMemoryStorage();
    const first = createAsyncJobJournal(storage);
    first.start({ id: 'j1', threadId: 't1', type: 'bash', label: 'x', createdAt: 1000 });
    await flush();
    const second = createAsyncJobJournal(storage);
    expect(await second.list()).toHaveLength(1);
  });

  it('恢复规划区分心跳正常与超时', async () => {
    const { storage } = createMemoryStorage();
    const journal = createAsyncJobJournal(storage);
    journal.start({ id: 'fresh', threadId: 't1', type: 'bash', label: 'a', createdAt: 1000 });
    journal.start({ id: 'stale', threadId: 't2', type: 'bash', label: 'b', createdAt: 1000 });
    journal.heartbeat(['fresh'], 9000);
    await flush();
    const plan = await journal.planInterrupted(10_000, 5000);
    const byId = new Map(plan.interrupted.map((item) => [item.record.id, item.reason]));
    expect(byId.get('fresh')).toBe('resumed');
    expect(byId.get('stale')).toBe('discarded');
    expect(plan.notes.length).toBe(2);
  });

  it('清理过期结算记录且保留运行中记录', async () => {
    const { storage } = createMemoryStorage();
    const journal = createAsyncJobJournal(storage, { settledRetentionMs: 100 });
    journal.start({ id: 'run', threadId: 't1', type: 'bash', label: 'a', createdAt: 1000 });
    journal.start({ id: 'done', threadId: 't1', type: 'bash', label: 'b', createdAt: 1000 });
    journal.settle('done', 'completed', 2000);
    await flush();
    expect(await journal.prune(5000)).toBe(1);
    await flush();
    const records = await journal.list();
    expect(records.map((record) => record.id)).toEqual(['run']);
  });

  it('结算记录超出上限时淘汰最旧', async () => {
    const { storage } = createMemoryStorage();
    const journal = createAsyncJobJournal(storage, { maxRecords: 10 });
    for (let index = 0; index < 15; index += 1) {
      journal.start({ id: `j${index}`, threadId: 't1', type: 'bash', label: 'x', createdAt: index });
      journal.settle(`j${index}`, 'completed', index + 100);
    }
    await flush();
    await journal.prune(10_000);
    await flush();
    const ids = (await journal.list()).map((record) => record.id);
    expect(ids).toHaveLength(10);
    expect(ids).toContain('j14');
    expect(ids).not.toContain('j0');
  });
});

describe('管理器与日志联动', () => {
  it('注册、结算与中断恢复均写入日志并投递', async () => {
    const { storage } = createMemoryStorage();
    const journal = createAsyncJobJournal(storage);
    const deliveries: string[] = [];
    const manager = new IdeAsyncJobManagerCore({
      onDeliver: async (_info, text) => {
        deliveries.push(text);
      },
      journal: {
        start: (input) => journal.start(input),
        heartbeat: (ids, now) => journal.heartbeat(ids, now),
        settle: (id, status, now) => journal.settle(id, status, now),
      },
      heartbeatMs: 60000,
    });

    let finish: (text: string) => void = () => undefined;
    const job = manager.register({
      threadId: 't1',
      label: 'npm run build',
      run: () => new Promise<string>((resolve) => {
        finish = resolve;
      }),
    });
    expect(job).not.toBeNull();
    await flush();
    expect((await journal.active()).map((record) => record.id)).toEqual([job?.id]);

    finish('done');
    await new Promise((resolve) => setTimeout(resolve, 10));
    await flush();
    expect((await journal.list())[0].status).toBe('completed');

    manager.restoreInterrupted({
      id: 'job_lost',
      threadId: 't1',
      type: 'bash',
      label: 'lost',
      startTime: 1,
      reason: '进程退出中断',
    });
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(deliveries).toContain('进程退出中断');
    void manager.dispose();
  });
});

describe('重启对账', () => {
  it('已结算未投递记录进入补投递范围，已投递记录不再出现', async () => {
    const { storage } = createMemoryStorage();
    const journal = createAsyncJobJournal(storage);
    journal.start({ id: 'pending', threadId: 't1', type: 'bash', label: 'a', createdAt: 1000 });
    journal.settle('pending', 'completed', 2000);
    journal.start({ id: 'delivered', threadId: 't1', type: 'bash', label: 'b', createdAt: 1000 });
    journal.settle('delivered', 'completed', 2000);
    journal.markDelivered('delivered', 2100);
    journal.start({ id: 'run', threadId: 't1', type: 'bash', label: 'c', createdAt: 1000 });
    await flush();
    const plan = await journal.planInterrupted(10_000, 5000);
    expect(plan.undelivered.map((record) => record.id)).toEqual(['pending']);
    expect(plan.interrupted.map((item) => item.record.id)).toEqual(['run']);
    expect(await journal.pendingDeliveryThreadIds()).toEqual(['t1']);
  });

  it('补投后标记已投递，二次启动不重复恢复', async () => {
    const { storage } = createMemoryStorage();
    const journal = createAsyncJobJournal(storage);
    journal.start({ id: 'run', threadId: 't1', type: 'bash', label: 'c', createdAt: 1000 });
    await flush();
    const first = await journal.planInterrupted(10_000, 5000);
    expect(first.interrupted.map((item) => item.record.id)).toEqual(['run']);
    await journal.settle('run', 'failed', 10_000);
    await journal.markDelivered('run', 10_000);
    const second = await journal.planInterrupted(20_000, 5000);
    expect(second.interrupted).toEqual([]);
    expect(second.undelivered).toEqual([]);
    expect(await journal.pendingDeliveryThreadIds()).toEqual([]);
  });

  it('worker 记录不进入主进程中断恢复', async () => {
    const { storage } = createMemoryStorage();
    const journal = createAsyncJobJournal(storage);
    journal.start({
      id: 'worker-run',
      threadId: 't1',
      type: 'bash',
      label: 'w',
      createdAt: 1000,
      origin: 'worker',
    });
    await flush();
    const plan = await journal.planInterrupted(10_000, 5000);
    expect(plan.interrupted).toEqual([]);
    expect(plan.undelivered).toEqual([]);
  });
});
