// info 领域库 schema 版本与迁移单测：版本窗口、单事务回滚、逐记录错误定位

import { DatabaseSync } from 'node:sqlite';

import { BASE_DDL } from './storeSchema';
import {
  OLDEST_SCHEMA,
  SCHEMA_VERSION,
  openSchema,
  runMigration,
  schemaVersionOf,
  setSchemaVersion,
  step,
  tooNew,
  tooOld,
} from './migrationCore';

/** 打开一个内存库并按需建表 */
function memoryDb(options: { tables?: boolean } = {}): DatabaseSync {
  const db = new DatabaseSync(':memory:');
  if (options.tables !== false) {
    db.exec(BASE_DDL);
  }
  return db;
}

describe('migrationCore 全新库', () => {
  it('建表后打上当前版本', () => {
    const db = memoryDb({ tables: false });
    expect(schemaVersionOf(db)).toBe(0);
    expect(openSchema(db)).toEqual({ from: 0, to: SCHEMA_VERSION });
    expect(schemaVersionOf(db)).toBe(SCHEMA_VERSION);
    const tables = db
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'ticket'")
      .all();
    expect(tables).toHaveLength(1);
    db.close();
  });

  it('版本已是最新时不再迁移', () => {
    const db = memoryDb({ tables: false });
    openSchema(db);
    expect(openSchema(db)).toEqual({ from: SCHEMA_VERSION, to: SCHEMA_VERSION });
    db.close();
  });
});

describe('migrationCore 版本窗口', () => {
  it('有表但没有版本号的旧库按最老可迁移版本接管', () => {
    const db = memoryDb();
    expect(openSchema(db)).toEqual({ from: 0, to: SCHEMA_VERSION });
    expect(schemaVersionOf(db)).toBe(SCHEMA_VERSION);
    db.close();
  });

  it('低于最老可迁移版本的库被拒并提示换目录', () => {
    const db = memoryDb();
    setSchemaVersion(db, OLDEST_SCHEMA - 1);
    expect(() => openSchema(db)).toThrow(/低于本版本可直接迁移的最老 schema/);
    db.close();
  });

  it('库版本高于程序支持时被拒并提示升级程序', () => {
    const db = memoryDb();
    setSchemaVersion(db, SCHEMA_VERSION + 1);
    expect(() => openSchema(db)).toThrow(/高于本程序支持/);
    db.close();
  });

  it('版本提示文案包含版本号与可操作建议', () => {
    expect(tooOld(OLDEST_SCHEMA - 1)).toContain(`最老 schema ${OLDEST_SCHEMA}`);
    expect(tooOld(OLDEST_SCHEMA - 1)).toContain('状态目录');
    expect(tooNew(SCHEMA_VERSION + 5)).toContain(String(SCHEMA_VERSION + 5));
  });

  it('被拒时库保持原版本且不改动数据', () => {
    const db = memoryDb();
    setSchemaVersion(db, SCHEMA_VERSION + 1);
    db.prepare('INSERT INTO kv (key, value) VALUES (?, ?)').run('k', 'v');
    expect(() => openSchema(db)).toThrow();
    expect(schemaVersionOf(db)).toBe(SCHEMA_VERSION + 1);
    const row = db.prepare('SELECT value FROM kv WHERE key = ?').get('k') as { value?: string };
    expect(row.value).toBe('v');
    db.close();
  });
});

describe('migrationCore 单事务', () => {
  it('某一步失败时整体回滚，版本与数据都保持旧态', () => {
    const db = memoryDb();
    setSchemaVersion(db, 1);
    db.prepare('INSERT INTO kv (key, value) VALUES (?, ?)').run('before', '1');
    expect(() =>
      runMigration(db, [
        () => db.prepare('UPDATE kv SET value = ? WHERE key = ?').run('2', 'before'),
        () => {
          throw new Error('boom');
        },
        () => setSchemaVersion(db, OLDEST_SCHEMA),
      ]),
    ).toThrow('boom');
    expect(schemaVersionOf(db)).toBe(1);
    const row = db.prepare('SELECT value FROM kv WHERE key = ?').get('before') as { value?: string };
    expect(row.value).toBe('1');
    db.close();
  });

  it('全部成功时一并提交', () => {
    const db = memoryDb();
    setSchemaVersion(db, 1);
    runMigration(db, [
      () => db.prepare('INSERT INTO kv (key, value) VALUES (?, ?)').run('after', 'x'),
      () => setSchemaVersion(db, OLDEST_SCHEMA),
    ]);
    expect(schemaVersionOf(db)).toBe(OLDEST_SCHEMA);
    db.close();
  });
});

describe('migrationCore 逐记录错误定位', () => {
  it('失败信息以记录名开头', () => {
    expect(() =>
      step('ticket T-042', () => {
        throw new Error('bad json');
      }),
    ).toThrow('ticket T-042: bad json');
  });

  it('保留原始错误便于追因', () => {
    const cause = new Error('disk full');
    try {
      step('decision D-7', () => {
        throw cause;
      });
      throw new Error('未如期抛出');
    } catch (error) {
      expect((error as Error & { cause?: unknown }).cause).toBe(cause);
    }
  });

  it('非 Error 抛出也能带记录名', () => {
    expect(() =>
      step('reply R-1', () => {
        throw 'plain';
      }),
    ).toThrow('reply R-1: plain');
  });

  it('成功时原样返回结果', () => {
    expect(step('kv k', () => 42)).toBe(42);
  });
});

describe('migrationCore 旧库迁移内容', () => {
  it('补齐回执序号并按时间升序编号', () => {
    const db = memoryDb();
    const insert = db.prepare(
      `INSERT INTO reply_receipt (id, ticket_id, conversation, purpose, text, seq, status, attempts, error, discarded, at)
       VALUES (?, NULL, 'c', 'answer', 'hi', 0, 'waiting', 0, NULL, NULL, ?)`,
    );
    insert.run('r-late', 200);
    insert.run('r-early', 100);
    setSchemaVersion(db, OLDEST_SCHEMA);

    expect(openSchema(db)).toEqual({ from: OLDEST_SCHEMA, to: SCHEMA_VERSION });
    const rows = db
      .prepare('SELECT id, seq FROM reply_receipt ORDER BY seq ASC')
      .all() as unknown as Array<{ id: string; seq: number }>;
    expect(rows).toEqual([
      { id: 'r-early', seq: 1 },
      { id: 'r-late', seq: 2 },
    ]);
    db.close();
  });

  it('已有序号不被覆盖，新号从最大序号继续', () => {
    const db = memoryDb();
    const insert = db.prepare(
      `INSERT INTO reply_receipt (id, ticket_id, conversation, purpose, text, seq, status, attempts, error, discarded, at)
       VALUES (?, NULL, 'c', 'answer', 'hi', ?, 'waiting', 0, NULL, NULL, ?)`,
    );
    insert.run('keep', 7, 100);
    insert.run('zero', 0, 200);
    setSchemaVersion(db, OLDEST_SCHEMA);
    openSchema(db);
    const rows = db
      .prepare('SELECT id, seq FROM reply_receipt ORDER BY id ASC')
      .all() as unknown as Array<{ id: string; seq: number }>;
    expect(rows).toEqual([
      { id: 'keep', seq: 7 },
      { id: 'zero', seq: 8 },
    ]);
    db.close();
  });

  it('同线程重复跟进只保留最后一条，答复按首次去重', () => {
    const db = memoryDb();
    const insert = db.prepare(
      `INSERT INTO ticket
       (id, title, decision_id, origin_json, mandate_json, execution_json, inputs_json, assignments_json,
        undelivered_json, delivery_json, attention_json, follows_json, answered_json, ended_json, created_at, updated_at, node_id)
       VALUES (?, 't', 'd', '{}', '{}', NULL, '[]', '[]', '[]', NULL, NULL, ?, ?, NULL, '2026-01-01T00:00:00Z', 1, 'local')`,
    );
    insert.run(
      'T-1',
      JSON.stringify([
        { thread: 'im:feishu:a:c1', own: true },
        { thread: 'im:feishu:a:c2', own: true },
        { thread: 'im:feishu:a:c1', own: false, closed: { at: 'x', outcome: 'merged' } },
      ]),
      JSON.stringify(['trg-1', 'trg-1', 'trg-2']),
    );
    insert.run('T-2', null, null);
    setSchemaVersion(db, OLDEST_SCHEMA);

    openSchema(db);

    const rows = db
      .prepare('SELECT id, follows_json, answered_json FROM ticket ORDER BY id ASC')
      .all() as unknown as Array<{
      id: string;
      follows_json: string | null;
      answered_json: string | null;
    }>;
    expect(rows[0].answered_json).toBe(JSON.stringify(['trg-1', 'trg-2']));
    const follows = JSON.parse(rows[0].follows_json ?? '[]') as Array<{ thread: string; own: boolean }>;
    expect(follows).toEqual([
      { thread: 'im:feishu:a:c1', own: false, closed: { at: 'x', outcome: 'merged' } },
      { thread: 'im:feishu:a:c2', own: true },
    ]);
    expect(rows[1].follows_json).toBeNull();
    expect(rows[1].answered_json).toBeNull();
    db.close();
  });

  it('迁移中途失败时整体回滚，版本与数据停在旧版', () => {
    const db = memoryDb();
    const insert = db.prepare(
      `INSERT INTO reply_receipt (id, ticket_id, conversation, purpose, text, seq, status, attempts, error, discarded, at)
       VALUES (?, NULL, 'c', 'answer', 'hi', 0, 'waiting', 0, NULL, NULL, ?)`,
    );
    insert.run('r-1', 100);
    setSchemaVersion(db, OLDEST_SCHEMA);
    // info 用触发器让补序号这一步失败，验证事务整体回滚
    db.exec(
      `CREATE TRIGGER guard_seq BEFORE UPDATE ON reply_receipt
       WHEN OLD.seq = 0 AND NEW.seq <> 0
       BEGIN SELECT RAISE(ABORT, '拒绝写入'); END`,
    );

    expect(() => openSchema(db)).toThrow(/reply r-1/);
    expect(schemaVersionOf(db)).toBe(OLDEST_SCHEMA);
    const row = db.prepare('SELECT seq FROM reply_receipt WHERE id = ?').get('r-1') as {
      seq?: number;
    };
    expect(row.seq).toBe(0);
    db.close();
  });
});
