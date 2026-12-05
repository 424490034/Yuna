/**
 * @jest-environment node
 */
// info knexSchemaInit 测试：版本门、幂等 apply、BUSY 有界重试与文件替换检测

import type { Knex } from 'knex';

import {
  initializeKnexSchema,
  readKnexSchemaVersion,
  type KnexSchemaInitOutcome,
} from '../knexSchemaInit';

/** 构造带 code 的 SQLite 错误 */
function sqliteError(code: string): Error {
  const error = new Error(code);
  (error as Error & { code?: string }).code = code;
  return error;
}

/** 极简 knex 替身：只实现 raw 并模拟 schema_meta 版本读写 */
class FakeKnex {
  /** 当前 schema 版本 */
  version = 0;

  /** 剩余 BUSY 失败次数（模拟写锁竞争） */
  busyFailures = 0;

  /** raw 调用次数 */
  calls = 0;

  /** 执行 raw（按语句前缀分发） */
  async raw(sql: string, params?: unknown[]): Promise<unknown> {
    this.calls += 1;
    if (this.busyFailures > 0) {
      this.busyFailures -= 1;
      throw sqliteError('SQLITE_BUSY');
    }
    const normalized = sql.replace(/\s+/g, ' ').trim().toUpperCase();
    if (normalized.startsWith('SELECT')) {
      return this.version > 0 ? [{ meta_value: String(this.version) }] : [];
    }
    if (normalized.startsWith('INSERT INTO')) {
      this.version = Number(params?.[1] ?? 0);
      return [];
    }
    return [];
  }
}

/** 以 knex 类型包装替身 */
function asKnex(fake: FakeKnex): Knex {
  return fake as unknown as Knex;
}

describe('initializeKnexSchema', () => {
  it('版本落后时执行 apply 并写入新版本，随后再次调用直接返回 current', async () => {
    const fake = new FakeKnex();
    let applied = 0;
    const first: KnexSchemaInitOutcome = await initializeKnexSchema({
      db: asKnex(fake),
      version: 2,
      apply: () => {
        applied += 1;
      },
    });
    expect(first).toBe('applied');
    expect(applied).toBe(1);
    expect(await readKnexSchemaVersion(asKnex(fake))).toBe(2);

    const second = await initializeKnexSchema({
      db: asKnex(fake),
      version: 2,
      apply: () => {
        applied += 1;
      },
    });
    expect(second).toBe('current');
    expect(applied).toBe(1);
  });

  it('BUSY 错误按退避重试，重试耗尽后抛出原错误', async () => {
    const fake = new FakeKnex();
    fake.busyFailures = 2;
    const delays: number[] = [];
    const outcome = await initializeKnexSchema({
      db: asKnex(fake),
      version: 1,
      apply: () => undefined,
      policy: {
        maxAttempts: 4,
        baseDelayMs: 10,
        sleep: async (ms) => {
          delays.push(ms);
        },
      },
    });
    expect(outcome).toBe('applied');
    expect(delays).toEqual([10, 20]);

    const exhausted = new FakeKnex();
    exhausted.busyFailures = 10;
    await expect(
      initializeKnexSchema({
        db: asKnex(exhausted),
        version: 1,
        apply: () => undefined,
        policy: { maxAttempts: 2, baseDelayMs: 1, sleep: async () => undefined },
      }),
    ).rejects.toMatchObject({ code: 'SQLITE_BUSY' });
  });

  it('文件身份变化时返回 replaced 且不执行 apply', async () => {
    const fake = new FakeKnex();
    let applied = false;
    const outcome = await initializeKnexSchema({
      db: asKnex(fake),
      version: 1,
      apply: () => {
        applied = true;
      },
      dbPath: 'x.db',
      identity: '1:2:3',
      stat: () => ({ dev: 9, ino: 9, birthtimeMs: 9 }),
    });
    expect(outcome).toBe('replaced');
    expect(applied).toBe(false);
  });
});
