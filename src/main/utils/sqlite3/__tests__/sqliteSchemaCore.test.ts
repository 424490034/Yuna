/**
 * @jest-environment node
 */
// info sqliteSchemaCore 测试：幂等 schema 只读快路径、READONLY 升级写事务、BUSY 分类与有界重试

import {
  classifySqliteError,
  initializeSqliteConnection,
  initializeSqliteSchema,
  isSqliteBusyError,
  isSqliteReadOnlyError,
  sqliteFileIdentity,
  type SqliteExecConnection,
} from '../sqliteSchemaCore';

/** 构造带 code 的错误 */
function sqliteError(code: string, errno?: number): Error {
  const error = new Error(code);
  const target = error as Error & { code?: string; errno?: number };
  target.code = code;
  if (errno !== undefined) target.errno = errno;
  return error;
}

/** 内存态假连接：记录事务语句并模拟 query_only 写拒绝 */
class FakeSqliteConnection implements SqliteExecConnection {
  inTransaction = false;
  queryOnly = false;
  statements: string[] = [];
  writes = 0;

  /** 执行事务语句 */
  exec(sql: string): unknown {
    this.statements.push(sql);
    if (sql.startsWith('BEGIN')) {
      this.inTransaction = true;
    } else if (sql === 'COMMIT' || sql === 'ROLLBACK') {
      this.inTransaction = false;
    }
    return undefined;
  }

  /** 读写 query_only */
  pragma(source: string): unknown {
    const normalized = source.trim().toLowerCase();
    if (normalized === 'query_only') {
      return [{ query_only: this.queryOnly ? 1 : 0 }];
    }
    if (normalized === 'query_only = on') {
      this.queryOnly = true;
      return undefined;
    }
    if (normalized === 'query_only = off') {
      this.queryOnly = false;
      return undefined;
    }
    return undefined;
  }

  /** 模拟一次 schema 写入（只读事务下抛 READONLY） */
  write(): void {
    if (this.queryOnly) {
      throw sqliteError('SQLITE_READONLY');
    }
    this.writes += 1;
  }
}

describe('classifySqliteError', () => {
  it('BUSY 家族（含 errno）识别为重试错误', () => {
    expect(classifySqliteError(sqliteError('SQLITE_BUSY'))).toBe('busy');
    expect(classifySqliteError(sqliteError('SQLITE_BUSY_SNAPSHOT'))).toBe('busy');
    expect(classifySqliteError(sqliteError('SQLITE_BUSY_TIMEOUT'))).toBe('busy');
    expect(classifySqliteError(sqliteError('SQLITE_BUSY_RECOVERY'))).toBe('busy');
    expect(classifySqliteError(sqliteError('X', 5))).toBe('busy');
    expect(classifySqliteError(sqliteError('X', 261))).toBe('busy');
    expect(classifySqliteError(sqliteError('X', 517))).toBe('busy');
    expect(classifySqliteError(sqliteError('X', 773))).toBe('busy');
  });

  it('LOCKED/CORRUPT/非 Error 不重试', () => {
    expect(classifySqliteError(sqliteError('SQLITE_LOCKED'))).toBe('other');
    expect(classifySqliteError(sqliteError('SQLITE_CORRUPT'))).toBe('other');
    expect(classifySqliteError('SQLITE_BUSY')).toBe('other');
    expect(classifySqliteError(undefined)).toBe('other');
    expect(isSqliteBusyError(sqliteError('SQLITE_LOCKED'))).toBe(false);
  });

  it('READONLY 单独识别', () => {
    expect(classifySqliteError(sqliteError('SQLITE_READONLY'))).toBe('readonly');
    expect(classifySqliteError(sqliteError('X', 8))).toBe('readonly');
    expect(isSqliteReadOnlyError(sqliteError('SQLITE_READONLY'))).toBe(true);
    expect(isSqliteBusyError(sqliteError('SQLITE_READONLY'))).toBe(false);
  });
});

describe('initializeSqliteSchema', () => {
  it('schema 已最新时只读事务返回，不抢写锁并恢复 query_only', () => {
    const connection = new FakeSqliteConnection();
    connection.queryOnly = true;
    initializeSqliteSchema(connection, () => undefined);
    expect(connection.statements).toEqual(['BEGIN', 'COMMIT']);
    expect(connection.queryOnly).toBe(true);
    expect(connection.writes).toBe(0);
  });

  it('apply 触发 READONLY 时升级 BEGIN IMMEDIATE 重跑并恢复原 query_only', () => {
    const connection = new FakeSqliteConnection();
    initializeSqliteSchema(connection, () => connection.write());
    expect(connection.statements).toEqual(['BEGIN', 'ROLLBACK', 'BEGIN IMMEDIATE', 'COMMIT']);
    expect(connection.writes).toBe(1);
    expect(connection.queryOnly).toBe(false);
  });

  it('已在事务中直接执行 apply，不嵌套事务', () => {
    const connection = new FakeSqliteConnection();
    connection.inTransaction = true;
    let called = 0;
    initializeSqliteSchema(connection, () => {
      called += 1;
    });
    expect(called).toBe(1);
    expect(connection.statements).toEqual([]);
  });
});

describe('sqliteFileIdentity', () => {
  it('正常返回 dev:ino:birthtimeMs', () => {
    expect(
      sqliteFileIdentity('x.db', () => ({ dev: 1, ino: 2, birthtimeMs: 3 })),
    ).toBe('1:2:3');
  });

  it('文件缺失为 null、其它 stat 失败为 undefined', () => {
    const missing = Object.assign(new Error('missing'), { code: 'ENOENT' });
    expect(
      sqliteFileIdentity('x.db', () => {
        throw missing;
      }),
    ).toBeNull();
    const denied = Object.assign(new Error('denied'), { code: 'EACCES' });
    expect(
      sqliteFileIdentity('x.db', () => {
        throw denied;
      }),
    ).toBeUndefined();
  });
});

describe('initializeSqliteConnection', () => {
  it('BUSY 两次后成功，休眠按 100/200ms 递增', async () => {
    const connection = new FakeSqliteConnection();
    const sleeps: number[] = [];
    let calls = 0;
    const result = await initializeSqliteConnection({
      dbPath: 'x.db',
      identity: undefined,
      getConnection: () => connection,
      initialize: () => {
        calls += 1;
        if (calls <= 2) {
          throw sqliteError('SQLITE_BUSY');
        }
        return 'ok';
      },
      policy: {
        maxAttempts: 4,
        baseDelayMs: 100,
        sleep: async (ms) => {
          sleeps.push(ms);
        },
      },
    });
    expect(result).toBe('ok');
    expect(calls).toBe(3);
    expect(sleeps).toEqual([100, 200]);
  });

  it('非 BUSY 错误立即抛出，不重试', async () => {
    const sleeps: number[] = [];
    let calls = 0;
    await expect(
      initializeSqliteConnection({
        dbPath: 'x.db',
        identity: undefined,
        getConnection: () => new FakeSqliteConnection(),
        initialize: () => {
          calls += 1;
          throw sqliteError('SQLITE_IOERR');
        },
        policy: {
          sleep: async (ms) => {
            sleeps.push(ms);
          },
        },
      }),
    ).rejects.toThrow('SQLITE_IOERR');
    expect(calls).toBe(1);
    expect(sleeps).toEqual([]);
  });

  it('BUSY 重试耗尽后抛出，休眠序列 100/200/400ms', async () => {
    const sleeps: number[] = [];
    let calls = 0;
    await expect(
      initializeSqliteConnection({
        dbPath: 'x.db',
        identity: undefined,
        getConnection: () => new FakeSqliteConnection(),
        initialize: () => {
          calls += 1;
          throw sqliteError('SQLITE_BUSY');
        },
        policy: {
          maxAttempts: 4,
          baseDelayMs: 100,
          sleep: async (ms) => {
            sleeps.push(ms);
          },
        },
      }),
    ).rejects.toThrow('SQLITE_BUSY');
    expect(calls).toBe(4);
    expect(sleeps).toEqual([100, 200, 400]);
  });

  it('文件身份变化返回 undefined，不执行初始化', async () => {
    let called = false;
    const result = await initializeSqliteConnection({
      dbPath: 'x.db',
      identity: '1:2:3',
      getConnection: () => new FakeSqliteConnection(),
      initialize: () => {
        called = true;
        return 'ok';
      },
      stat: () => ({ dev: 9, ino: 9, birthtimeMs: 9 }),
    });
    expect(result).toBeUndefined();
    expect(called).toBe(false);
  });
});
