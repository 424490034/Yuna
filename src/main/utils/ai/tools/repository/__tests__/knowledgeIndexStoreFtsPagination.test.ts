/**
 * @jest-environment node
 */
// info FTS 索引单测：触发器去除 MAX 子查询改走 rowid、补 fts_rowid 索引、LIMIT 分页绑定

jest.mock('electron', () => ({
  app: { getPath: jest.fn(() => '/tmp/test-user-data-fts-pagination') },
}));

// info 避免真实落盘：仅屏蔽目录创建
jest.mock('fs', () => ({
  ...jest.requireActual('fs'),
  mkdirSync: jest.fn(),
}));

// info 记录执行的 SQL 与绑定参数
const mockQueries: Array<{ sql: string; params: unknown[] }> = [];
const mockExec = jest.fn();

const mockPrepare = jest.fn((sql: string) => ({
  all: jest.fn((...params: unknown[]) => {
    mockQueries.push({ sql, params });
    if (/bm25\s*\(/i.test(sql)) {
      return [{ unit_id: 'unit-1', body: '正文', score: -1 }];
    }
    return [];
  }),
  get: jest.fn(() => ({ count: 0 })),
  run: jest.fn(),
}));

jest.mock('better-sqlite3', () =>
  jest.fn().mockImplementation(() => ({
    prepare: mockPrepare,
    exec: mockExec,
    close: jest.fn(),
    transaction: jest.fn((fn: () => void) => {
      const wrapped = jest.fn(fn);
      wrapped.bind = jest.fn(() => wrapped);
      return wrapped;
    }),
  })),
);

import { KnowledgeIndexStore } from '../KnowledgeIndexStore';

describe('KnowledgeIndexStore FTS 触发器与分页', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockQueries.length = 0;
  });

  it('插入触发器使用 rowid，杜绝 MAX(fts_rowid) 全表子查询', () => {
    new KnowledgeIndexStore('base-fts');
    const schema = String(mockExec.mock.calls[0]?.[0] ?? '');

    // info 重建触发器以替换旧定义
    expect(schema).toContain('DROP TRIGGER IF EXISTS search_text_ai');
    // info 直接复用隐式 rowid 作为 fts_rowid
    expect(schema).toContain('fts_rowid = NEW.rowid');
    expect(schema).toContain('VALUES (NEW.rowid, NEW.text)');
    // info 剔除注释后再断言，旧的 O(N^2) MAX 子查询必须从 SQL 中消失
    const executableSql = schema.replace(/--.*$/gm, '');
    expect(executableSql).not.toMatch(/MAX\s*\(\s*fts_rowid/i);
  });

  it('补充 fts_rowid 索引用于回表取正文', () => {
    new KnowledgeIndexStore('base-idx');
    const schema = String(mockExec.mock.calls[0]?.[0] ?? '');
    expect(schema).toContain('idx_search_text_fts_rowid');
    expect(schema).toContain('ON search_text(fts_rowid)');
  });

  it('FTS 查询使用绑定 LIMIT 分页且无 OFFSET', () => {
    const store = new KnowledgeIndexStore('base-limit');
    store.search({ query: 'hello', mode: 'bm25', topK: 7 });

    const ftsQuery = mockQueries.find((query) => /bm25\s*\(/i.test(query.sql));
    expect(ftsQuery).toBeDefined();
    expect(ftsQuery!.sql).toMatch(/LIMIT\s+\?/);
    expect(ftsQuery!.sql).not.toMatch(/OFFSET/i);
    // info 最后一个绑定参数为 topK，实现 id/LIMIT 式分页
    expect(ftsQuery!.params[ftsQuery!.params.length - 1]).toBe(7);
  });

  it('FTS 回表通过 fts_rowid 关联（有索引可走）', () => {
    const store = new KnowledgeIndexStore('base-join');
    store.search({ query: 'hello', mode: 'bm25', topK: 5 });

    const ftsQuery = mockQueries.find((query) => /bm25\s*\(/i.test(query.sql));
    expect(ftsQuery!.sql).toMatch(/st\.fts_rowid\s*=\s*search_text_fts\.rowid/);
  });
});
