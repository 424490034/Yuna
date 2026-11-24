/**
 * @jest-environment node
 */
// info 知识索引查询加固单测：排序确定性 tie-breaker、索引版本随写入递增
jest.mock('electron', () => ({
  app: { getPath: jest.fn(() => '/tmp/test-user-data-query-hardening'), isPackaged: false },
}));

jest.mock('fs', () => ({
  ...jest.requireActual('fs'),
  mkdirSync: jest.fn(),
}));

// info 记录查询 SQL 与写语句
let executedQueries: Array<{ sql: string; params: unknown[] }> = [];
let runChanges = 1;

const mockPrepare = jest.fn((sql: string) => ({
  all: jest.fn((...params: unknown[]) => {
    executedQueries.push({ sql, params });
    if (/bm25\s*\(/i.test(sql)) {
      return [{ unit_id: 'unit-1', body: '正文', score: -1 }];
    }
    return [];
  }),
  get: jest.fn(() => ({ count: 0 })),
  run: jest.fn(() => ({ changes: runChanges })),
}));

jest.mock('better-sqlite3', () =>
  jest.fn().mockImplementation(() => ({
    prepare: mockPrepare,
    exec: jest.fn(),
    close: jest.fn(),
    transaction: jest.fn((fn: () => void) => {
      const wrapped = jest.fn(fn);
      wrapped.bind = jest.fn(() => wrapped);
      return wrapped;
    }),
  })),
);

import { KnowledgeIndexStore } from '../KnowledgeIndexStore';
import { JsCosineDriver } from '../VectorSearchDriver';

describe('KnowledgeIndexStore 查询排序确定性', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    executedQueries = [];
    runChanges = 1;
  });

  it('FTS 排序追加 unit_id tie-breaker，避免同分结果漂移', () => {
    const store = new KnowledgeIndexStore('base-order');
    store.search({ query: 'hello', mode: 'bm25', topK: 5 });

    const ftsQuery = executedQueries.find((query) => /bm25\s*\(/i.test(query.sql));
    expect(ftsQuery).toBeDefined();
    expect(ftsQuery!.sql).toMatch(/ORDER BY\s+score\s+ASC\s*,\s*su\.unit_id\s+ASC/i);
  });

  it('FTS 分页仍走 LIMIT 绑定且不出现 OFFSET', () => {
    const store = new KnowledgeIndexStore('base-order-limit');
    store.search({ query: 'hello', mode: 'bm25', topK: 3 });
    const ftsQuery = executedQueries.find((query) => /bm25\s*\(/i.test(query.sql));
    expect(ftsQuery!.sql).toMatch(/LIMIT\s+\?/);
    expect(ftsQuery!.sql).not.toMatch(/OFFSET/i);
  });
});

describe('JsCosineDriver 同分排序确定性', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('余弦分数相同时按 unit_id 升序', () => {
    const db = {
      prepare: jest.fn(() => ({
        all: jest.fn(() => [
          { unit_id: 'z', vector_blob: Buffer.from(new Float32Array([1, 0]).buffer) },
          { unit_id: 'a', vector_blob: Buffer.from(new Float32Array([1, 0]).buffer) },
          { unit_id: 'm', vector_blob: Buffer.from(new Float32Array([1, 0]).buffer) },
        ]),
      })),
    };
    const driver = new JsCosineDriver(db as never);
    const results = driver.search(new Float32Array([1, 0]), 10);
    expect(results.map((row) => row.unitId)).toEqual(['a', 'm', 'z']);
  });
});

describe('KnowledgeIndexStore 索引版本', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    executedQueries = [];
    runChanges = 1;
  });

  it('初始版本为 0，重建与删除后递增', () => {
    const store = new KnowledgeIndexStore('base-version');
    expect(store.getIndexVersion()).toBe(0);

    store.rebuildMaterial('material-1', 'docs/a.md', [
      { chunkId: 'chunk-1', content: '正文' },
    ]);
    expect(store.getIndexVersion()).toBe(1);

    store.deleteByChunkIds(['chunk-1']);
    expect(store.getIndexVersion()).toBe(2);
  });

  it('清理无变化时不递增版本', () => {
    runChanges = 0;
    const store = new KnowledgeIndexStore('base-version-noop');
    expect(store.deleteOrphanSearchText()).toBe(0);
    expect(store.getIndexVersion()).toBe(0);
  });
});
