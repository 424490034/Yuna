// info 知识库任务生命周期测试
// info 覆盖：JobStore 行字段映射（snake_case → camelCase）与任务真正被执行到终态
// info DB 驱动层 mock 为返回 snake_case 列名的内存引擎，与真实 SQLite SELECT * 行为一致

// info jsdom 环境可能缺少 setImmediate，先兜底（JobManager.enqueueJob 依赖它触发 processLoop）
if (typeof setImmediate === 'undefined') {
  (globalThis as Record<string, unknown>).setImmediate = (
    fn: (...args: unknown[]) => void,
    ...args: unknown[]
  ) => setTimeout(fn, 0, ...args);
}

// info 模拟真实 SQLite 行（列名保持 snake_case）
type MockRow = Record<string, unknown>;
const mockJobRows: MockRow[] = [];

// info 任务表列定义（与 JobStore initSchema 的 INSERT 列序一致）
const INSERT_COLS = [
  'id',
  'type',
  'status',
  'base_id',
  'item_id',
  'idempotency_key',
  'progress',
  'created_at',
  'updated_at',
  'retry_count',
  'max_retries',
  'metadata',
];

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

// info mock 任务处理器：记录调用即可，断言任务是否真正被执行
jest.mock('../JobHandlers', () => ({
  handleReindexJob: jest.fn().mockResolvedValue(undefined),
  handleReindexItemJob: jest.fn().mockResolvedValue(undefined),
  handleDeleteItemJob: jest.fn().mockResolvedValue(undefined),
  handleAddItemJob: jest.fn().mockResolvedValue(undefined),
  handleScanJob: jest.fn().mockResolvedValue(undefined),
}));

// info mock better-sqlite3：按 SQL 特征分发到内存行存储，返回原始 snake_case 行
jest.mock('better-sqlite3', () => {
  return jest.fn().mockImplementation(() => ({
    pragma: jest.fn(),
    exec: jest.fn(),
    close: jest.fn(),
    prepare: (sql: string) => ({
      run: (...args: unknown[]) => {
        if (sql.includes('INSERT INTO knowledge_jobs')) {
          const row: MockRow = {};
          INSERT_COLS.forEach((col, i) => {
            row[col] = args[i];
          });
          mockJobRows.push(row);
          return { changes: 1 };
        }
        if (sql.includes('UPDATE knowledge_jobs')) {
          const setPart = sql.slice(sql.indexOf('SET') + 4, sql.indexOf('WHERE'));
          const setCols = setPart
            .split(',')
            .map((s) => s.trim().split(/\s+/)[0])
            .filter(Boolean);
          const id = args[args.length - 1];
          const row = mockJobRows.find((r) => r.id === id);
          if (row) {
            setCols.forEach((col, i) => {
              row[col] = args[i];
            });
            return { changes: 1 };
          }
          return { changes: 0 };
        }
        return { changes: 0 };
      },
      all: (...args: unknown[]) => {
        if (sql.includes('FROM knowledge_jobs WHERE status = ?')) {
          const status = args[0];
          const limit = typeof args[1] === 'number' ? args[1] : undefined;
          let rows = mockJobRows.filter((r) => r.status === status);
          rows =
            sql.includes('ORDER BY created_at DESC')
              ? [...rows].sort((a, b) => (b.created_at as number) - (a.created_at as number))
              : [...rows].sort((a, b) => (a.created_at as number) - (b.created_at as number));
          if (limit !== undefined) rows = rows.slice(0, limit);
          return rows.map((r) => ({ ...r }));
        }
        if (sql.includes('FROM knowledge_jobs WHERE base_id = ?')) {
          return mockJobRows
            .filter((r) => r.base_id === args[0])
            .sort((a, b) => (b.created_at as number) - (a.created_at as number))
            .map((r) => ({ ...r }));
        }
        return [];
      },
      get: (...args: unknown[]) => {
        if (sql.includes('FROM knowledge_jobs WHERE id = ?')) {
          const row = mockJobRows.find((r) => r.id === args[0]);
          return row ? { ...row } : undefined;
        }
        if (sql.includes('WHERE idempotency_key = ?')) {
          const rows = mockJobRows
            .filter((r) => r.idempotency_key === args[0])
            .sort((a, b) => (b.created_at as number) - (a.created_at as number));
          return rows[0] ? { ...rows[0] } : undefined;
        }
        return undefined;
      },
    }),
  }));
});

import { jobManager } from '../JobManager';
import { jobStore } from '../JobStore';
import { handleScanJob, handleReindexJob, handleAddItemJob } from '../JobHandlers';

// info 轮询等待条件成立（超时抛错，让卡死任务显性失败）
async function waitFor(cond: () => boolean, timeoutMs = 3000): Promise<void> {
  const start = Date.now();
  while (!cond()) {
    if (Date.now() - start > timeoutMs) {
      throw new Error('waitFor 超时：条件未在限时内成立');
    }
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
}

describe('知识库任务生命周期', () => {
  beforeEach(() => {
    mockJobRows.length = 0;
    jest.clearAllMocks();
  });

  afterAll(() => {
    jobManager.stopProcessing();
  });

  // info 行映射：查询返回 camelCase 字段，maxRetries 必须有值（否则调度循环静默卡死）
  test('getPendingJobs 返回 camelCase 任务字段', async () => {
    const created = jobStore.createJob('reindex', 5, 'item-9', { source: 'test' }, 'key-x');

    const pending = jobStore.getPendingJobs(10);
    const found = pending.find((j) => j.id === created.id);

    expect(found).toBeDefined();
    expect(found!.baseId).toBe(5);
    expect(found!.itemId).toBe('item-9');
    expect(found!.maxRetries).toBe(3);
    expect(found!.retryCount).toBe(0);
    expect(found!.createdAt).toBe(created.createdAt);
    expect(found!.idempotencyKey).toBe('key-x');
    // info metadata 写入时为 JSON 字符串，读出应还原为对象
    expect(found!.metadata).toEqual({ source: 'test' });
  });

  // info 行映射：运行中任务查询（启动恢复路径）同样要拿到 baseId
  test('getRunningJobs 返回 camelCase 任务字段', async () => {
    const created = jobStore.createJob('scan', 7, undefined, undefined, 'key-run');
    jobStore.updateJobStatus(created.id, 'running', { startedAt: Date.now() });

    const running = jobStore.getRunningJobs();
    const found = running.find((j) => j.id === created.id);

    expect(found).toBeDefined();
    expect(found!.baseId).toBe(7);
    expect(found!.maxRetries).toBe(3);
  });

  // info 端到端：入队的扫描任务必须真正被执行并到达 completed 终态
  test('扫描任务入队后被执行到完成', async () => {
    jobManager.startProcessing();

    const job = await jobManager.enqueueJob('scan', 1, undefined, 'scan-lifecycle-1');

    await waitFor(() => jobStore.getJobById(job.id)?.status === 'completed');

    expect(handleScanJob).toHaveBeenCalledTimes(1);
    const dispatched = (handleScanJob as jest.Mock).mock.calls[0][0];
    // info 分发给 handler 的任务对象必须携带正确 baseId
    expect(dispatched.baseId).toBe(1);
    expect(dispatched.type).toBe('scan');

    const stored = jobStore.getJobById(job.id);
    expect(stored!.status).toBe('completed');
    expect(stored!.progress).toBe(100);

    jobManager.stopProcessing();
  });

  // info 端到端：重建任务同样执行到完成（重建会先扫描目录）
  test('重建任务入队后被执行到完成', async () => {
    jobManager.startProcessing();

    const job = await jobManager.enqueueJob('reindex', 2, undefined, 'reindex-lifecycle-1');

    await waitFor(() => jobStore.getJobById(job.id)?.status === 'completed');

    expect(handleReindexJob).toHaveBeenCalledTimes(1);
    const dispatched = (handleReindexJob as jest.Mock).mock.calls[0][0];
    expect(dispatched.baseId).toBe(2);

    jobManager.stopProcessing();
  });

  // info 扫描产生的 add-item 任务也要能执行（知识项真正进入索引）
  test('扫描产出的 add-item 任务被执行到完成', async () => {
    jobManager.startProcessing();

    const job = await jobManager.enqueueJob('add-item', 1, 'item-abc', 'add-lifecycle-1');

    await waitFor(() => jobStore.getJobById(job.id)?.status === 'completed');

    expect(handleAddItemJob).toHaveBeenCalledTimes(1);
    const dispatched = (handleAddItemJob as jest.Mock).mock.calls[0][0];
    expect(dispatched.itemId).toBe('item-abc');

    jobManager.stopProcessing();
  });
});
