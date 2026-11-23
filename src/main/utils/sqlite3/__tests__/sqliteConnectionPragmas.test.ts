/**
 * SQLite 连接级 PRAGMA 测试
 *
 * 覆盖：WAL/NORMAL/busy_timeout/外键逐连接应用一次、无重复、afterCreate 成功与失败分支。
 */

import {
  SQLITE_BUSY_TIMEOUT_MS,
  SQLITE_CONNECTION_PRAGMAS,
  applySqliteConnectionPragmas,
  createSqliteAfterCreate,
  type SqlitePragmaConnection,
} from '../sqliteConnectionPragmas';

/** 记录 pragma 调用的假连接 */
function createRecordingConnection(): { connection: SqlitePragmaConnection; statements: string[] } {
  const statements: string[] = [];
  return {
    statements,
    connection: {
      pragma(statement: string): unknown {
        statements.push(statement);
        return undefined;
      },
    },
  };
}

describe('sqliteConnectionPragmas', () => {
  it('对连接应用 WAL、NORMAL、busy_timeout 与外键且不重复', () => {
    const { connection, statements } = createRecordingConnection();
    applySqliteConnectionPragmas(connection);

    expect(statements).toEqual([
      `busy_timeout = ${SQLITE_BUSY_TIMEOUT_MS}`,
      'journal_mode = WAL',
      'synchronous = NORMAL',
      'foreign_keys = ON',
    ]);
    expect(new Set(statements).size).toBe(statements.length);
    expect(SQLITE_CONNECTION_PRAGMAS).toHaveLength(4);
  });

  it('afterCreate 成功时回调连接并已应用 PRAGMA', () => {
    const { connection, statements } = createRecordingConnection();
    const done = jest.fn();
    createSqliteAfterCreate()(connection, done);

    expect(done).toHaveBeenCalledWith(null, connection);
    expect(statements).toHaveLength(4);
  });

  it('afterCreate 失败时回传错误并按已完成语句停止', () => {
    const statements: string[] = [];
    const failure = new Error('pragma failed');
    const connection: SqlitePragmaConnection = {
      pragma(statement: string): unknown {
        statements.push(statement);
        if (statement.startsWith('synchronous')) {
          throw failure;
        }
        return undefined;
      },
    };
    const done = jest.fn();
    createSqliteAfterCreate()(connection, done);

    expect(done).toHaveBeenCalledWith(failure, connection);
    expect(statements).toEqual([
      `busy_timeout = ${SQLITE_BUSY_TIMEOUT_MS}`,
      'journal_mode = WAL',
      'synchronous = NORMAL',
    ]);
  });
});
