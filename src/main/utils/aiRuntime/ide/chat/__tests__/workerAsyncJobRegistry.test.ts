/** worker 后台作业登记与合并排序测试。 */

import type { IdeAsyncResultFrame } from '../../../../ai/tools/ide/protocol';
import {
  createAsyncJobJournal,
  type AsyncJobJournalRecord,
  type AsyncJobJournalStorage,
} from '../asyncJobJournalCore';
import { buildIdeAsyncJobSnapshots } from '../asyncJobSnapshotCore';
import {
  clearWorkerAsyncJobs,
  hasWorkerAsyncJob,
  listWorkerAsyncJobSnapshots,
  mergeAsyncJobSnapshots,
  recordWorkerAsyncJobResult,
  restoreWorkerAsyncJobs,
  setWorkerAsyncJobJournal,
} from '../workerAsyncJobRegistry';

/** 构造 worker 结果帧 */
function makeFrame(patch: Partial<IdeAsyncResultFrame> = {}): IdeAsyncResultFrame {
  return {
    type: 'async-result',
    sessionKey: 'thread-1',
    job: {
      id: 'bg_1',
      type: 'eval',
      status: 'completed',
      startTime: 100,
      label: '单元格 1',
    },
    text: '结果正文',
    ...patch,
  };
}

/** 内存存储 */
function createMemoryStorage(): AsyncJobJournalStorage {
  let stored: string | null = null;
  return {
    read: async () => stored,
    write: async (text) => {
      stored = text;
    },
  };
}

/** 等待异步落盘完成 */
function flush(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

/** 构造日志记录 */
function makeJournalRecord(
  patch: Partial<AsyncJobJournalRecord> = {},
): AsyncJobJournalRecord {
  return {
    id: 'bg_1',
    threadId: 'thread-1',
    type: 'eval',
    label: '单元格 1',
    origin: 'worker',
    status: 'completed',
    createdAt: 100,
    lastHeartbeatAt: 500,
    endedAt: 500,
    ...patch,
  };
}

beforeEach(() => {
  clearWorkerAsyncJobs();
  setWorkerAsyncJobJournal(null);
});

describe('worker 作业登记', () => {
  it('登记结算帧为可查询快照', () => {
    recordWorkerAsyncJobResult(makeFrame(), 500);
    const [snapshot] = listWorkerAsyncJobSnapshots(500);
    expect(snapshot).toMatchObject({
      id: 'bg_1',
      type: 'eval',
      status: 'completed',
      label: '单元格 1',
      startTime: 100,
      endTime: 500,
    });
    expect(snapshot.progressText).toContain('已完成');
    expect(snapshot.widgetInputs[0]?.text).toContain('结果正文');
    expect(hasWorkerAsyncJob('bg_1')).toBe(true);
  });

  it('同一作业再次回推时覆盖状态并保留开始时间', () => {
    recordWorkerAsyncJobResult(
      makeFrame({
        job: { id: 'bg_2', type: 'eval', status: 'running', startTime: 1000 },
      }),
      1200,
    );
    recordWorkerAsyncJobResult(
      makeFrame({
        job: { id: 'bg_2', type: 'eval', status: 'failed', label: '单元格 2' },
        text: '执行失败',
      }),
      3000,
    );
    const jobs = listWorkerAsyncJobSnapshots(3000);
    expect(jobs).toHaveLength(1);
    expect(jobs[0]).toMatchObject({
      id: 'bg_2',
      status: 'failed',
      label: '单元格 2',
      startTime: 1000,
      endTime: 3000,
    });
    expect(jobs[0].widgetInputs[0]?.text).toContain('执行失败');
  });

  it('缺少标签与开始时间时使用作业类型与当前时间兜底', () => {
    recordWorkerAsyncJobResult(
      makeFrame({
        job: { id: 'bg_3', type: 'eval', status: 'completed' },
      }),
      800,
    );
    expect(listWorkerAsyncJobSnapshots(800)[0]).toMatchObject({
      label: 'eval',
      startTime: 800,
    });
  });
});

describe('后台任务快照合并', () => {
  it('合并主进程与 worker 任务并按开始时间倒序', () => {
    recordWorkerAsyncJobResult(
      makeFrame({ job: { id: 'bg_new', type: 'eval', status: 'completed', startTime: 300 } }),
      400,
    );
    recordWorkerAsyncJobResult(
      makeFrame({ job: { id: 'bg_old', type: 'eval', status: 'completed', startTime: 100 } }),
      400,
    );
    const mainJobs = buildIdeAsyncJobSnapshots(
      [{ id: 'job_main', type: 'bash', status: 'running', label: '主进程任务', startTime: 200 }],
      400,
    );
    const merged = mergeAsyncJobSnapshots(mainJobs, listWorkerAsyncJobSnapshots(400));
    expect(merged.map((job) => job.id)).toEqual(['bg_new', 'job_main', 'bg_old']);
  });

  it('相同 id 以先出现的来源为准', () => {
    const mainJobs = buildIdeAsyncJobSnapshots(
      [{ id: 'bg_dup', type: 'bash', status: 'running', label: '主进程', startTime: 500 }],
      600,
    );
    recordWorkerAsyncJobResult(
      makeFrame({ job: { id: 'bg_dup', type: 'eval', status: 'completed', startTime: 500 } }),
      600,
    );
    const merged = mergeAsyncJobSnapshots(mainJobs, listWorkerAsyncJobSnapshots(600));
    expect(merged).toHaveLength(1);
    expect(merged[0]).toMatchObject({ type: 'bash', label: '主进程' });
  });

  it('保留 task 类型不被折叠为命令', () => {
    recordWorkerAsyncJobResult(
      makeFrame({ job: { id: 'bg_task', type: 'task', status: 'completed', startTime: 100 } }),
      400,
    );
    expect(listWorkerAsyncJobSnapshots(400)[0]).toMatchObject({ type: 'task' });
  });
});

describe('worker 作业日志持久化与恢复', () => {
  it('登记结算作业时写入日志并标记 worker 来源', async () => {
    const journal = createAsyncJobJournal(createMemoryStorage());
    setWorkerAsyncJobJournal({
      start: (input) => journal.start(input),
      settle: (id, status, now) => journal.settle(id, status, now),
    });

    recordWorkerAsyncJobResult(makeFrame(), 500);
    await flush();

    const [record] = await journal.list();
    expect(record).toMatchObject({
      id: 'bg_1',
      threadId: 'thread-1',
      origin: 'worker',
      type: 'eval',
      status: 'completed',
      createdAt: 100,
      endedAt: 500,
    });
  });

  it('启动时恢复最近已结算作业并跳过运行中记录', () => {
    const restored = restoreWorkerAsyncJobs(
      [
        makeJournalRecord({ id: 'done', endedAt: 900 }),
        makeJournalRecord({ id: 'failed', status: 'failed', endedAt: 800 }),
        makeJournalRecord({ id: 'running', status: 'running', endedAt: undefined }),
        makeJournalRecord({ id: 'main', origin: 'main', endedAt: 700 }),
      ],
      { now: 1000 },
    );

    expect(restored).toBe(2);
    expect(listWorkerAsyncJobSnapshots(1000).map((job) => job.id)).toEqual([
      'done',
      'failed',
    ]);
  });

  it('过期记录不恢复', () => {
    const restored = restoreWorkerAsyncJobs(
      [
        makeJournalRecord({ id: 'fresh', endedAt: 9_000 }),
        makeJournalRecord({ id: 'expired', endedAt: 1_000 }),
      ],
      { now: 10_000, retentionMs: 2_000 },
    );

    expect(restored).toBe(1);
    expect(listWorkerAsyncJobSnapshots(10_000).map((job) => job.id)).toEqual(['fresh']);
  });

  it('超出保留上限时只恢复最新的记录', () => {
    const records = Array.from({ length: 5 }, (_item, index) =>
      makeJournalRecord({ id: `bg_${index}`, endedAt: 100 + index }),
    );
    const restored = restoreWorkerAsyncJobs(records, { now: 10_000, maxRecords: 2 });

    expect(restored).toBe(2);
    expect(listWorkerAsyncJobSnapshots(10_000).map((job) => job.id)).toEqual([
      'bg_4',
      'bg_3',
    ]);
  });

  it('已存在的作业 id 不被恢复项覆盖', () => {
    recordWorkerAsyncJobResult(
      makeFrame({ job: { id: 'bg_1', type: 'eval', status: 'running', startTime: 100 } }),
      200,
    );
    const restored = restoreWorkerAsyncJobs([makeJournalRecord()], { now: 1000 });

    expect(restored).toBe(0);
    expect(listWorkerAsyncJobSnapshots(1000)[0]).toMatchObject({ status: 'running' });
  });
});
