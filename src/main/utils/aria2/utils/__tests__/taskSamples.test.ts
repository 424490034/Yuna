/** 单任务采样插入执行器 */
const mockInsertRun = jest.fn();
/** 单任务采样裁剪执行器 */
const mockTrimRun = jest.fn();
/** 单任务采样查询执行器 */
const mockQueryAll = jest.fn();
/** 单任务采样清理执行器 */
const mockCleanupRun = jest.fn();
/** 通用执行器 */
const mockRun = jest.fn(() => ({ changes: 0 }));
/** 建表执行器 */
const mockExec = jest.fn();

// 按 SQL 特征分发桩，避免测试加载 Electron ABI 的原生模块
const mockPrepare = jest.fn((sql: string) => {
  if (sql.includes('INSERT INTO aria2_task_sample')) {
    return { run: mockInsertRun };
  }
  if (sql.includes('DELETE FROM aria2_task_sample') && sql.includes('OFFSET')) {
    return { run: mockTrimRun };
  }
  if (sql.includes('SELECT downSpeed')) {
    return { all: mockQueryAll };
  }
  if (sql.includes('DELETE FROM aria2_task_sample WHERE createTime <')) {
    return { run: mockCleanupRun };
  }
  return { run: mockRun, all: jest.fn(), get: jest.fn() };
});

// 事务桩直接执行回调
const mockTransaction = jest.fn(
  (fn: (...args: unknown[]) => unknown) => (...args: unknown[]) => fn(...args),
);

jest.mock('better-sqlite3', () => {
  return jest.fn(() => ({
    prepare: mockPrepare,
    transaction: mockTransaction,
    exec: mockExec,
    pragma: jest.fn((key: string) => (key === 'page_size' ? 4096 : 1)),
    close: jest.fn(),
  }));
});

jest.mock('node:fs', () => ({
  existsSync: jest.fn(() => true),
  mkdirSync: jest.fn(),
}));

jest.mock('../../../logger', () => ({
  aria2Logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() },
}));

jest.mock('../../utils/index', () => ({
  getUserDataPath: () => 'C:/mock-user-data',
}));

import Aria2HistoryStore from '../../storage/Aria2HistoryStore';
import { appendTaskSample, TASK_SAMPLE_RETENTION_LIMIT } from '../taskSamples';

describe('appendTaskSample', () => {
  it('追加采样并保留指定数量', () => {
    const samples = [
      { createTime: 1, downloadSpeed: 10, uploadSpeed: 1, completedLength: 1, totalLength: 10 },
      { createTime: 2, downloadSpeed: 20, uploadSpeed: 2, completedLength: 2, totalLength: 10 },
    ];
    const next = appendTaskSample(
      samples,
      {
        createTime: 3,
        downloadSpeed: 30,
        uploadSpeed: 3,
        completedLength: 3,
        totalLength: 10,
      },
      2,
    );

    expect(next).toHaveLength(2);
    expect(next.map((item) => item.createTime)).toEqual([2, 3]);
  });
});

describe('Aria2HistoryStore 单任务采样', () => {
  /** 打开临时数据库实例 */
  const openStore = () => {
    const store = new Aria2HistoryStore();
    store.open();
    jest.clearAllMocks();
    return store;
  };

  it('创建单任务采样表与索引', () => {
    const store = new Aria2HistoryStore();
    store.open();

    const ddl = mockExec.mock.calls.map(([sql]) => String(sql)).join('\n');
    expect(ddl).toContain('CREATE TABLE IF NOT EXISTS aria2_task_sample');
    expect(ddl).toContain('idx_task_sample_gid_create_time');
    expect(ddl).toContain('idx_task_sample_create_time');
    expect(TASK_SAMPLE_RETENTION_LIMIT).toBe(3600);
    store.close();
  });

  it('同一批次只开启一次事务并写入全部采样', () => {
    const store = openStore();

    store.insertTaskSamples([
      {
        gid: 'gid-1',
        createTime: 1,
        downloadSpeed: 10,
        uploadSpeed: 1,
        completedLength: 100,
        totalLength: 1000,
      },
      {
        gid: 'gid-1',
        createTime: 2,
        downloadSpeed: 20,
        uploadSpeed: 2,
        completedLength: 200,
        totalLength: 1000,
      },
      {
        gid: 'gid-2',
        createTime: 3,
        downloadSpeed: 30,
        uploadSpeed: 3,
        completedLength: 300,
        totalLength: 1000,
      },
    ]);

    expect(mockTransaction).toHaveBeenCalledTimes(1);
    expect(mockInsertRun).toHaveBeenCalledTimes(3);
    expect(mockTrimRun).toHaveBeenCalledTimes(2);
    expect(mockTrimRun).toHaveBeenCalledWith(
      'gid-1',
      TASK_SAMPLE_RETENTION_LIMIT,
    );
    expect(mockTrimRun).toHaveBeenCalledWith(
      'gid-2',
      TASK_SAMPLE_RETENTION_LIMIT,
    );
    store.close();
  });

  it('查询结果按时间升序返回', () => {
    const store = openStore();
    mockQueryAll.mockReturnValue([
      {
        downSpeed: 20,
        upSpeed: 2,
        completedLength: 200,
        totalLength: 1000,
        createTime: 2,
      },
      {
        downSpeed: 10,
        upSpeed: 1,
        completedLength: 100,
        totalLength: 1000,
        createTime: 1,
      },
    ]);

    const samples = store.queryTaskSamples('gid-1', 2);

    expect(mockQueryAll).toHaveBeenCalledWith('gid-1', 2);
    expect(samples.map((sample) => sample.createTime)).toEqual([1, 2]);
    expect(samples[1].downloadSpeed).toBe(20);
    store.close();
  });

  it('清理时按保留天数删除过期采样', () => {
    const store = openStore();

    store.cleanup();

    expect(mockCleanupRun).toHaveBeenCalledTimes(1);
    expect(mockCleanupRun).toHaveBeenCalledWith(expect.any(Number));
    store.close();
  });
});
