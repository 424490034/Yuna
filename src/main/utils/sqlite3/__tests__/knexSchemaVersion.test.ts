/**
 * @jest-environment node
 */
// info 存量库 schema 版本升级回归：新增表依赖版本递增触发全量建表注册回调

/** 模拟存量库当前记录的 schema 版本 */
let mockStoredVersion = 1;

// info knex 替身：只实现 schema 版本读写与迁移所需的最小接口
jest.mock('knex', () => ({
  __esModule: true,
  default: jest.fn(() => ({
    raw: jest.fn(async (sql: string, params?: unknown[]) => {
      const normalized = sql.replace(/\s+/g, ' ').trim().toUpperCase();
      if (normalized.startsWith('SELECT')) {
        return mockStoredVersion > 0
          ? [{ meta_value: String(mockStoredVersion) }]
          : [];
      }
      if (normalized.startsWith('INSERT')) {
        mockStoredVersion = Number(params?.[1] ?? 0);
      }
      return [];
    }),
    schema: {
      hasTable: jest.fn(async () => true),
      createTable: jest.fn(async () => undefined),
    },
    destroy: jest.fn(async () => undefined),
  })),
}));

import { KnexDatabase } from '../knex';

describe('DatabaseService 存量库 schema 版本升级', () => {
  afterAll(() => {
    KnexDatabase.close();
  });

  it('存量库版本落后时执行已注册的建表任务并推进版本', async () => {
    let migrated = 0;
    KnexDatabase.register(async () => {
      migrated += 1;
    });

    await KnexDatabase.connect('test-knex-schema-version.sqlite');

    expect(migrated).toBe(1);
    expect(mockStoredVersion).toBeGreaterThan(1);
  });
});
