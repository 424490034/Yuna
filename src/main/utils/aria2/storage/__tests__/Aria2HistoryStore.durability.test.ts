/** 活动事件行 */
interface ActivityRow {
  gid: string;
  kind: string;
  occurredAt: number;
  accuracy: string;
  createTime: number;
}

/** 活动元数据 */
let activityMeta: {
  generation: string;
  trackingStartedAt: number;
  revision: number;
  coverageGapAt: number | null;
} | null = null;

/** 传输元数据 */
let transferTotals: {
  downloadBytes: bigint;
  uploadBytes: bigint;
  trackingStartedAt: number;
  coverageGapAt: number | null;
  revision: number;
  updatedAt: number | null;
} | null = null;

/** 活动事件表 */
let activityRows = new Map<string, ActivityRow>();
/** 传输分桶 */
let transferBuckets = new Map<string, {
  downloadBytes: bigint;
  uploadBytes: bigint;
  updatedAt: number;
}>();
/** 迁移标记 */
const migrations = new Set<string>();
/** 任务状态 */
const taskStates = new Map<string, { status: string; updatedAt: number }>();
/** 单任务采样 */
const taskSamples: Array<{
  gid: string;
  downloadSpeed: number;
  uploadSpeed: number;
  completedLength: number;
  totalLength: number;
  createTime: number;
}> = [];
/** 清理 SQL */
const executedCleanup: string[] = [];
/** 清理调用参数 */
const cleanupCalls: Array<{ sql: string; params: unknown[] }> = [];

/** 创建语句桩 */
const makeStatement = (sql: string) => {
  const statement = {
    safeIntegers: () => statement,
    get: (): unknown => {
      if (sql.includes('FROM aria2_activity_meta')) {
        return activityMeta ?? undefined;
      }
      if (sql.includes('FROM aria2_transfer_totals') && sql.includes('trackingStartedAt')) {
        return transferTotals ?? undefined;
      }
      if (sql.includes('FROM aria2_transfer_totals')) {
        return transferTotals ?? undefined;
      }
      if (sql.includes('SELECT key FROM aria2_stats_migration')) {
        return undefined;
      }
      if (sql.includes('SELECT MIN(createTime)')) {
        return { value: null };
      }
      return undefined;
    },
    all: (...params: unknown[]): unknown => {
      if (sql.includes('FROM aria2_stats_migration')) {
        return [];
      }
      if (sql.includes('FROM aria2_activity_event')) {
        return [];
      }
      if (sql.includes('FROM aria2_task_activity_event')) {
        const from = Number(params[0]);
        const to = Number(params[1]);
        return Array.from(activityRows.values()).filter(
          (row) => row.occurredAt >= from && row.occurredAt < to,
        );
      }
      if (sql.includes('FROM aria2_transfer_bucket')) {
        const from = Number(params[0]);
        const to = Number(params[1]);
        return Array.from(transferBuckets.entries())
          .filter(([key]) => Number(key) >= from && Number(key) < to)
          .map(([, value]) => value);
      }
      if (sql.includes('FROM aria2_transfer_daily')) {
        return [];
      }
      if (sql.includes('FROM aria2_task_sample')) {
        const gid = String(params[0]);
        const limit = Number(params[1] ?? 180);
        return taskSamples
          .filter((row) => row.gid === gid)
          .sort((a, b) => b.createTime - a.createTime)
          .slice(0, limit)
          .map((row) => ({
            downSpeed: row.downloadSpeed,
            upSpeed: row.uploadSpeed,
            completedLength: row.completedLength,
            totalLength: row.totalLength,
            createTime: row.createTime,
          }));
      }
      if (sql.includes('FROM aria2_task_state')) {
        return Array.from(taskStates.entries()).map(([gid, value]) => ({
          gid,
          status: value.status,
          updatedAt: value.updatedAt,
        }));
      }
      return [];
    },
    run: (...params: unknown[]) => {
      if (sql.includes('INSERT OR IGNORE INTO aria2_activity_meta')) {
        activityMeta = {
          generation: String(params[0]),
          trackingStartedAt: Number(params[1]),
          revision: 0,
          coverageGapAt: null,
        };
        return { changes: 1 };
      }
      if (sql.includes('UPDATE aria2_activity_meta')) {
        if (!activityMeta) {
          return { changes: 0 };
        }
        if (sql.includes('coverageGapAt = ?')) {
          const at = Number(params[0]);
          if (
            activityMeta.coverageGapAt !== null &&
            activityMeta.coverageGapAt <= at
          ) {
            return { changes: 0 };
          }
          activityMeta.coverageGapAt = at;
          activityMeta.revision += 1;
          return { changes: 1 };
        }
        if (sql.includes('revision = revision + ?')) {
          activityMeta.revision += Number(params[0]);
          return { changes: 1 };
        }
        activityMeta.revision += 1;
        if (sql.includes('trackingStartedAt = ?')) {
          activityMeta.trackingStartedAt = Number(params[0]);
        }
        return { changes: 1 };
      }
      if (sql.includes('INSERT OR IGNORE INTO aria2_task_activity_event')) {
        const key = `${params[0]}:${params[1]}`;
        if (activityRows.has(key)) {
          return { changes: 0 };
        }
        activityRows.set(key, {
          gid: String(params[0]),
          kind: String(params[1]),
          occurredAt: Number(params[2]),
          accuracy: String(params[3]),
          createTime: Number(params[4]),
        });
        return { changes: 1 };
      }
      if (sql.includes('INSERT OR REPLACE INTO aria2_stats_migration')) {
        migrations.add(String(params[0]));
        return { changes: 1 };
      }
      if (sql.includes('INSERT OR IGNORE INTO aria2_transfer_totals')) {
        transferTotals = {
          downloadBytes: 0n,
          uploadBytes: 0n,
          trackingStartedAt: Number(params[0]),
          coverageGapAt: null,
          revision: 0,
          updatedAt: null,
        };
        return { changes: 1 };
      }
      if (
        sql.includes('UPDATE aria2_transfer_totals') &&
        sql.includes('downloadBytes = downloadBytes + ?')
      ) {
        if (!transferTotals) {
          return { changes: 0 };
        }
        transferTotals.downloadBytes += BigInt(params[0] as bigint);
        transferTotals.uploadBytes += BigInt(params[1] as bigint);
        transferTotals.revision += 1;
        transferTotals.updatedAt = Number(params[2]);
        return { changes: 1 };
      }
      if (
        sql.includes('UPDATE aria2_transfer_totals') &&
        sql.includes('coverageGapAt = ?')
      ) {
        if (!transferTotals) {
          return { changes: 0 };
        }
        const at = Number(params[0]);
        if (
          transferTotals.coverageGapAt !== null &&
          transferTotals.coverageGapAt <= at
        ) {
          return { changes: 0 };
        }
        transferTotals.coverageGapAt = at;
        transferTotals.revision += 1;
        return { changes: 1 };
      }
      if (sql.includes('INSERT INTO aria2_transfer_bucket')) {
        const key = String(params[0]);
        const existing = transferBuckets.get(key);
        const down = BigInt(params[1] as bigint);
        const up = BigInt(params[2] as bigint);
        transferBuckets.set(key, {
          downloadBytes: (existing?.downloadBytes ?? 0n) + down,
          uploadBytes: (existing?.uploadBytes ?? 0n) + up,
          updatedAt: Number(params[3]),
        });
        return { changes: 1 };
      }
      if (sql.includes('INSERT INTO aria2_task_sample')) {
        taskSamples.push({
          gid: String(params[0]),
          downloadSpeed: Number(params[1]),
          uploadSpeed: Number(params[2]),
          completedLength: Number(params[3]),
          totalLength: Number(params[4]),
          createTime: Number(params[5]),
        });
        return { changes: 1 };
      }
      if (sql.includes('INSERT INTO aria2_task_state')) {
        taskStates.set(String(params[0]), {
          status: String(params[1]),
          updatedAt: Number(params[2]),
        });
        return { changes: 1 };
      }
      if (sql.startsWith('DELETE FROM')) {
        executedCleanup.push(sql);
        cleanupCalls.push({ sql, params });
        return { changes: 0 };
      }
      return { changes: 0 };
    },
  };
  return statement;
};

/** SQL 桩 */
const mockPrepare = jest.fn((sql: string) => makeStatement(sql));

jest.mock('better-sqlite3', () => {
  return jest.fn(() => ({
    prepare: mockPrepare,
    transaction: (fn: (...args: unknown[]) => unknown) =>
      (...args: unknown[]) =>
        fn(...args),
    exec: (sql: string) => {
      executedCleanup.push(sql);
    },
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

jest.mock('../../notice/aria2NotificationPolicy', () => ({
  buildNotificationHiddenFilter: () => ({ clause: '', params: [] }),
}));

import Aria2HistoryStore from '../Aria2HistoryStore';

describe('Aria2HistoryStore 耐久统计', () => {
  /** 存储实例 */
  let store: Aria2HistoryStore;

  beforeEach(() => {
    activityMeta = null;
    transferTotals = null;
    activityRows = new Map();
    transferBuckets = new Map();
    migrations.clear();
    taskStates.clear();
    taskSamples.length = 0;
    executedCleanup.length = 0;
    cleanupCalls.length = 0;
    mockPrepare.mockClear();
    store = new Aria2HistoryStore();
    store.open();
  });

  it('记录活动事件时去重并递增修订号', () => {
    const first = store.recordTaskActivity({
      gid: 'g1',
      kind: 'submitted',
      occurredAt: Date.now(),
      accuracy: 'exact',
    });
    const duplicate = store.recordTaskActivity({
      gid: 'g1',
      kind: 'submitted',
      occurredAt: Date.now(),
      accuracy: 'exact',
    });

    expect(first?.revision).toBe(1);
    expect(duplicate).toBeNull();
    expect(activityMeta?.revision).toBe(1);
  });

  it('活动快照按日聚合且返回覆盖率', () => {
    const now = new Date(2026, 4, 2, 12).getTime();
    const todayStart = new Date(2026, 4, 2, 0).getTime();
    store.recordTaskActivity({
      gid: 'g1',
      kind: 'submitted',
      occurredAt: todayStart + 1,
      accuracy: 'exact',
    });
    store.recordTaskActivity({
      gid: 'g1',
      kind: 'download_completed',
      occurredAt: todayStart + 2,
      accuracy: 'recovered',
    });
    store.markActivityCoverageGap(todayStart + 3);

    const snapshot = store.queryActivitySnapshot(now, 1);
    expect(snapshot.generation).toBeTruthy();
    expect(snapshot.revision).toBe(3);
    expect(snapshot.coverage.coverageGapAt).toBe(todayStart + 3);
    expect(snapshot.days[0]).toMatchObject({
      submitted: 1,
      downloadCompleted: 1,
      recoveredDownloadCompleted: 1,
    });
  });

  it('传输分桶累加并可通过查询返回 BigInt', () => {
    const bucket = Date.now();
    store.checkpointTransfer(
      new Map([
        [bucket, { downloadBytes: 10n, uploadBytes: 5n }],
      ]),
      bucket,
    );
    store.checkpointTransfer(
      new Map([
        [bucket, { downloadBytes: 20n, uploadBytes: 7n }],
      ]),
      bucket + 1,
    );

    const result = store.queryPersistedTransfer(bucket, bucket + 1);
    expect(result.downloadBytes).toBe(30n);
    expect(result.uploadBytes).toBe(12n);
    expect(result.todayDownloadBytes).toBe(30n);
    expect(result.todayUploadBytes).toBe(12n);
    expect(result.revision).toBe(2);
  });

  it('清理保留活动 371 天并裁剪 90 天传输分桶', () => {
    const now = Date.now();
    store.cleanup();
    const day = 24 * 60 * 60 * 1000;
    const activityDelete = cleanupCalls.find((call) =>
      call.sql.includes('aria2_task_activity_event'),
    );
    const bucketDelete = cleanupCalls.find((call) =>
      call.sql.includes('aria2_transfer_bucket'),
    );
    const sampleDelete = cleanupCalls.find((call) =>
      call.sql.includes('aria2_task_sample'),
    );

    expect(activityDelete).toBeDefined();
    expect(bucketDelete).toBeDefined();
    expect(sampleDelete).toBeDefined();
    expect(now - Number(activityDelete?.params[0])).toBeGreaterThanOrEqual(
      370 * day,
    );
    expect(now - Number(bucketDelete?.params[0])).toBeGreaterThanOrEqual(
      89 * day,
    );
  });

  it('单任务速度采样重启后可回读', () => {
    store.insertTaskSamples([
      {
        gid: 'g1',
        createTime: 100,
        downloadSpeed: 10,
        uploadSpeed: 2,
        completedLength: 30,
        totalLength: 100,
      },
      {
        gid: 'g1',
        createTime: 200,
        downloadSpeed: 20,
        uploadSpeed: 4,
        completedLength: 60,
        totalLength: 100,
      },
    ]);

    const reopened = new Aria2HistoryStore();
    reopened.open();
    expect(reopened.queryTaskSamples('g1', 10)).toEqual([
      {
        createTime: 100,
        downloadSpeed: 10,
        uploadSpeed: 2,
        completedLength: 30,
        totalLength: 100,
      },
      {
        createTime: 200,
        downloadSpeed: 20,
        uploadSpeed: 4,
        completedLength: 60,
        totalLength: 100,
      },
    ]);
  });

  it('任务状态可落库并回读', () => {
    store.upsertTaskStates([
      { gid: 'g1', status: 'active', updatedAt: 100 },
      { gid: 'g2', status: 'complete', updatedAt: 200 },
    ]);
    expect(store.queryTaskStates()).toEqual([
      { gid: 'g1', status: 'active', updatedAt: 100 },
      { gid: 'g2', status: 'complete', updatedAt: 200 },
    ]);
  });
});
