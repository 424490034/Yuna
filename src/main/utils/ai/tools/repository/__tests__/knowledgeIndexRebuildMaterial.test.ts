/**
 * KnowledgeIndexStore.rebuildMaterial 旧索引清理回归测试
 *
 * 背景：search_text 用 chunkId（unit_id）作 target_id，
 * 而重建材料时曾用 materialId 作 target_id 删除旧行 → 命中 0 行，
 * 旧 FTS 行残留，重建后仍会召回已被替换的旧内容（脏召回、内容对不上）。
 */

jest.mock('electron', () => ({
  app: { getPath: jest.fn(() => '/tmp/test-user-data-rebuild') },
}));

// info 记录所有写语句及其绑定参数
let runCalls: Array<{ sql: string; params: unknown[] }> = [];

const mockPrepare = jest.fn((sql: string) => ({
  all: jest.fn(() => {
    // info 模拟旧分块查询：返回一个待清理的旧分块
    if (/SELECT unit_id, content_hash FROM search_unit/i.test(sql)) {
      return [{ unit_id: 'old-chunk-1', content_hash: 'hash-old' }];
    }
    return [];
  }),
  run: jest.fn((...params: unknown[]) => {
    runCalls.push({ sql, params });
  }),
  get: jest.fn(() => ({ count: 0 })),
}));

jest.mock('better-sqlite3', () =>
  jest.fn().mockImplementation(() => ({
    prepare: mockPrepare,
    transaction: jest.fn((fn: () => void) => {
      const wrapped = jest.fn(fn);
      wrapped.bind = jest.fn(() => wrapped);
      return wrapped;
    }),
    exec: jest.fn(),
    close: jest.fn(),
  })),
);

import { KnowledgeIndexStore } from '../KnowledgeIndexStore';

describe('KnowledgeIndexStore.rebuildMaterial 旧索引清理', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    runCalls = [];
  });

  it('按旧分块 ID 删除 search_text（用 materialId 会命中 0 行）', () => {
    const store = new KnowledgeIndexStore('base-rebuild-del');
    store.rebuildMaterial('material-1', 'docs/a.md', [
      { chunkId: 'new-chunk-1', content: '新内容' },
    ]);

    const deletes = runCalls.filter((call) =>
      /DELETE FROM search_text/i.test(call.sql),
    );
    expect(deletes).toHaveLength(1);
    expect(deletes[0].params).toEqual(['unit', 'old-chunk-1']);
  });

  it('写入 search_text 时 target_id 用分块 ID，target_type 与读取端一致', () => {
    const store = new KnowledgeIndexStore('base-rebuild-insert');
    store.rebuildMaterial('material-2', 'docs/b.md', [
      { chunkId: 'new-chunk-9', content: '正文九' },
    ]);

    const insert = runCalls.find((call) =>
      /INSERT INTO search_text/i.test(call.sql),
    );
    expect(insert).toBeDefined();
    expect(insert?.params).toEqual([
      'new-chunk-9_body',
      'unit',
      'new-chunk-9',
      'body',
      '正文九',
      expect.any(String),
    ]);
  });
});
