// info DatabaseService 建表注册时机测试：先注册后连接 / 连接后注册补执行 / 补执行失败不产生未处理拒绝

import { KnexDatabase } from '../knex';

// info knex 模块 mock：connect 拿到桩 db，不触真实 SQLite
const mockHasTable = jest.fn(async () => false);
const mockCreateTable = jest.fn(async () => undefined);
/** 模拟 schema 版本表的当前值 */
let mockSchemaVersion = 0;
/** 模拟 schema 版本读写 */
const mockRaw = jest.fn(async (sql: string, params?: unknown[]) => {
  const normalized = sql.replace(/\s+/g, ' ').trim().toUpperCase();
  if (normalized.startsWith('SELECT')) {
    return mockSchemaVersion > 0
      ? [{ meta_value: String(mockSchemaVersion) }]
      : [];
  }
  if (normalized.startsWith('INSERT')) {
    mockSchemaVersion = Number(params?.[1] ?? 0);
  }
  return [];
});
jest.mock('knex', () => ({
  __esModule: true,
  default: jest.fn(() => ({
    raw: mockRaw,
    schema: { hasTable: mockHasTable, createTable: mockCreateTable },
    destroy: jest.fn(async () => undefined),
  })),
}));

// info 等待微任务与补执行链落地
const flushAsync = async (): Promise<void> => {
  await new Promise((resolve) => setTimeout(resolve, 0));
};

// info 收集未处理拒绝（补执行失败不应外溢）
const rejections: unknown[] = [];
const rejectionListener = (reason: unknown): void => {
  rejections.push(reason);
};
process.on('unhandledRejection', rejectionListener);

afterAll(() => {
  process.off('unhandledRejection', rejectionListener);
  KnexDatabase.close();
});

describe('DatabaseService 建表注册时机', () => {
  it('先注册后连接：invokeAll 在连接时执行注册任务', async () => {
    const earlyFn = jest.fn(async () => undefined);
    KnexDatabase.register(earlyFn);
    await KnexDatabase.connect('test-knex-register.sqlite');
    expect(earlyFn).toHaveBeenCalledTimes(1);
  });

  it('连接后注册：register 内部补执行建表任务（模拟 lazy import 的 store）', async () => {
    expect(KnexDatabase.isConnected()).toBe(true);
    const lateFn = jest.fn(async () => undefined);
    KnexDatabase.register(lateFn);
    await flushAsync();
    expect(lateFn).toHaveBeenCalledTimes(1);
  });

  it('连接后注册失败：错误被捕获记录，不产生未处理拒绝', async () => {
    const before = rejections.length;
    KnexDatabase.register(async () => {
      throw new Error('boom-create-table');
    });
    await flushAsync();
    expect(rejections.length).toBe(before);
  });
});
