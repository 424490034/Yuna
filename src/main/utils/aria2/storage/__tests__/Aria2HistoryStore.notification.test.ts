/** 通知展示行 */
interface FakeNotificationRow {
  /** 主键 */
  id: number;
  /** 幂等键 */
  sourceKey: string | null;
  /** 分类 */
  category: string;
  /** 级别 */
  severity: string;
  /** 标题 */
  title: string;
  /** 正文 */
  body: string;
  /** 任务标识 */
  gid: string;
  /** 是否已读 */
  isRead: number;
  /** 创建时间 */
  createTime: number;
}

/** 内存展示行 */
let mockRows: FakeNotificationRow[] = [];
/** 内存幂等台账 */
let mockLedger = new Set<string>();
/** 自增主键 */
let mockNextId = 1;

/** 过滤隐藏分类 */
const filterVisible = (hiddenKinds: unknown[]): FakeNotificationRow[] =>
  mockRows.filter(
    (row) => !hiddenKinds.includes(row.category),
  );

/** 分发 SQL 的桩实现 */
const mockPrepare = jest.fn((sql: string) => {
  if (sql.includes('PRAGMA table_info')) {
    return { all: () => [{ name: 'sourceKey' }] };
  }
  if (sql.includes('INSERT OR IGNORE INTO aria2_notification_occurrence')) {
    return {
      run: (sourceKey: string, gid: string, createTime: number) => {
        if (mockLedger.has(sourceKey)) {
          return { changes: 0 };
        }
        mockLedger.add(sourceKey);
        return { changes: 1, gid, createTime };
      },
    };
  }
  if (sql.includes('INSERT INTO aria2_notification')) {
    return {
      run: (
        sourceKey: string | null,
        category: string,
        severity: string,
        title: string,
        body: string,
        gid: string,
        createTime: number,
      ) => {
        const id = mockNextId;
        mockNextId += 1;
        mockRows.push({
          id,
          sourceKey,
          category,
          severity,
          title,
          body,
          gid,
          isRead: 0,
          createTime,
        });
        return { changes: 1, lastInsertRowid: id };
      },
    };
  }
  if (sql.includes('SELECT id, sourceKey') && sql.includes('WHERE id = ?')) {
    return {
      get: (id: number) => mockRows.find((row) => row.id === id),
    };
  }
  if (sql.includes('SELECT COUNT(*) AS count')) {
    return {
      get: (...hiddenKinds: unknown[]) =>
        ({
          count: filterVisible(hiddenKinds).filter((row) => !row.isRead)
            .length,
        }),
    };
  }
  if (sql.includes('UPDATE aria2_notification SET isRead = 1 WHERE id = ?')) {
    return {
      run: (id: number) => {
        const row = mockRows.find((item) => item.id === id && !item.isRead);
        if (!row) {
          return { changes: 0 };
        }
        row.isRead = 1;
        return { changes: 1 };
      },
    };
  }
  if (sql.includes('UPDATE aria2_notification SET isRead = 1')) {
    return {
      run: (...hiddenKinds: unknown[]) => {
        const rows = filterVisible(hiddenKinds).filter((row) => !row.isRead);
        rows.forEach((row) => {
          row.isRead = 1;
        });
        return { changes: rows.length };
      },
    };
  }
  if (sql.includes('DELETE FROM aria2_notification WHERE 1 = 1')) {
    return {
      run: (...hiddenKinds: unknown[]) => {
        const hidden = new Set(hiddenKinds.map(String));
        const before = mockRows.length;
        mockRows = mockRows.filter((row) => hidden.has(row.category));
        return { changes: before - mockRows.length };
      },
    };
  }
  if (sql.includes('SELECT id, sourceKey') && sql.includes('LIMIT ?')) {
    return {
      all: (...params: unknown[]) => {
        const limit = Number(params[params.length - 1] ?? 100);
        const hiddenKinds = params.slice(0, -1);
        const onlyUnread = sql.includes('AND isRead = 0');
        return filterVisible(hiddenKinds)
          .filter((row) => !onlyUnread || !row.isRead)
          .sort((a, b) => b.createTime - a.createTime)
          .slice(0, limit);
      },
    };
  }
  return { run: () => ({ changes: 0 }), get: () => undefined, all: () => [] };
});

jest.mock('better-sqlite3', () => {
  return jest.fn(() => ({
    prepare: mockPrepare,
    transaction: (fn: () => unknown) => () => fn(),
    exec: jest.fn(),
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

import Aria2HistoryStore from '../Aria2HistoryStore';

/** 构造通知输入 */
const makeNotification = (
  sourceKey: string,
  category: 'task-complete' | 'task-error' | 'engine',
  time = Date.now(),
) => ({
  sourceKey,
  category,
  severity: category === 'task-error' ? ('error' as const) : ('info' as const),
  title: `${category}-${sourceKey}`,
  body: 'body',
  gid: 'g1',
  createTime: time,
});

describe('Aria2HistoryStore 通知幂等与隐藏分类', () => {
  /** 存储实例 */
  let store: Aria2HistoryStore;

  beforeEach(() => {
    mockRows = [];
    mockLedger = new Set();
    mockNextId = 1;
    mockPrepare.mockClear();
    store = new Aria2HistoryStore();
    store.open();
  });

  it('相同 sourceKey 只写入一次', () => {
    expect(
      store.insertNotification(
        makeNotification('task:g1:task-complete', 'task-complete'),
      ),
    ).toBeDefined();
    expect(
      store.insertNotification(
        makeNotification('task:g1:task-complete', 'task-complete'),
      ),
    ).toBeUndefined();
    expect(store.queryNotifications()).toHaveLength(1);
  });

  it('清空展示列表后相同 sourceKey 仍不重复写入', () => {
    store.insertNotification(
      makeNotification('task:g1:task-complete', 'task-complete'),
    );
    store.clearNotifications();
    expect(store.queryNotifications()).toHaveLength(0);
    expect(
      store.insertNotification(
        makeNotification('task:g1:task-complete', 'task-complete'),
      ),
    ).toBeUndefined();
    expect(store.queryNotifications()).toHaveLength(0);
  });

  it('隐藏分类不进入列表与未读计数', () => {
    store.insertNotification(
      makeNotification('task:g1:task-complete', 'task-complete', 1),
    );
    store.insertNotification(
      makeNotification('task:g1:task-error', 'task-error', 2),
    );
    store.insertNotification(makeNotification('engine:1', 'engine', 3));

    expect(
      store.queryNotifications(100, false, ['task-complete']).map(
        (item) => item.category,
      ),
    ).toEqual(['engine', 'task-error']);
    expect(store.countUnread(['task-complete'])).toBe(2);
  });

  it('仅未读筛选只返回未读记录', () => {
    const first = store.insertNotification(
      makeNotification('task:g1:task-complete', 'task-complete', 1),
    );
    store.insertNotification(
      makeNotification('task:g1:task-error', 'task-error', 2),
    );
    expect(first).toBeDefined();
    store.markRead(first!.id);

    expect(store.queryNotifications(100, true)).toHaveLength(1);
    expect(store.countUnread()).toBe(1);
  });

  it('隐藏分类不参与全部已读与清空', () => {
    const hiddenRecord = store.insertNotification(
      makeNotification('task:g1:task-complete', 'task-complete', 1),
    );
    store.insertNotification(
      makeNotification('task:g1:task-error', 'task-error', 2),
    );
    const hidden = ['task-complete'];

    expect(store.markAllRead(hidden)).toBe(true);
    expect(store.countUnread(hidden)).toBe(0);
    expect(store.countUnread()).toBe(1);
    expect(
      store
        .queryNotifications(100, false, [])
        .find((item) => item.id === hiddenRecord!.id)?.isRead,
    ).toBe(false);

    store.clearNotifications(hidden);
    expect(store.queryNotifications(100, false, [])).toHaveLength(1);
    expect(store.queryNotifications(100, false, [])[0].category).toBe(
      'task-complete',
    );
  });
});
