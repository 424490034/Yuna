/**
 * 向量检索 target_type 一致性回归测试
 *
 * 背景：search_text 的 target_type 写入端取值为 'unit'（分块级搜索单元），
 * 而向量检索的 SQL 曾用 'search_unit' 作等值条件。两边取值不一致时
 * JOIN 恒不命中，向量召回永远为空且不报错，表现为
 * 「知识库里有文档，但检索不出内容」。
 *
 * 本套件以「只有 target_type='unit' 的行才存在」的库行为锁死该契约。
 */

jest.mock('electron', () => ({
  app: { getPath: jest.fn(() => '/tmp/test-user-data-vector-tt') },
}));

// info 记录所有下发过的 SQL，供断言实际过滤条件
let executedQueries: Array<{ sql: string; params: unknown[] }> = [];

// info 模拟索引库真实行为：仅 target_type = 'unit' 的记录可被读出
const unitFilterPattern = /st\.target_type = 'unit'/;

const mockPrepare = jest.fn((sql: string) => ({
  all: jest.fn((...params: unknown[]) => {
    executedQueries.push({ sql, params });
    if (/vec_distance_cosine/i.test(sql)) {
      return unitFilterPattern.test(sql) ? [{ unit_id: 'u1', dist: 0.1 }] : [];
    }
    if (/vector_blob/i.test(sql)) {
      return unitFilterPattern.test(sql)
        ? [
            {
              unit_id: 'u1',
              vector_blob: Buffer.from(new Float32Array([1, 0]).buffer),
            },
          ]
        : [];
    }
    if (/st\.target_id IN/i.test(sql)) {
      return unitFilterPattern.test(sql)
        ? [{ target_id: 'u1', text: '示例正文' }]
        : [];
    }
    return [];
  }),
  run: jest.fn(),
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

import Database from 'better-sqlite3';
import { JsCosineDriver } from '../VectorSearchDriver';
import { KnowledgeIndexStore } from '../KnowledgeIndexStore';
import { KNOWLEDGE_SEARCH_TEXT_UNIT_TARGET_TYPE } from '../knowledgeIndexTargetType';

describe('向量检索 target_type 一致性', () => {
  beforeEach(() => {
    executedQueries = [];
    mockPrepare.mockClear();
  });

  it('写入端与读取端共用同一 target_type 取值（unit）', () => {
    expect(KNOWLEDGE_SEARCH_TEXT_UNIT_TARGET_TYPE).toBe('unit');
  });

  it('JsCosineDriver 向 search_text 的过滤条件使用 unit', () => {
    const fakeDb = new Database('/tmp/vec.sqlite') as unknown as Database.Database;
    const driver = new JsCosineDriver(fakeDb);
    const out = driver.search(new Float32Array([1, 0]), 5);

    const vectorSql = executedQueries
      .map((q) => q.sql)
      .find((sql) => /vector_blob/i.test(sql));
    expect(vectorSql).toBeDefined();
    expect(vectorSql).toContain("st.target_type = 'unit'");
    // info 写出错误取值会把 JOIN 打空，这里显式禁止
    expect(vectorSql).not.toContain("target_type = 'search_unit'");
    expect(out).toEqual([{ unitId: 'u1', score: 1 }]);
  });

  it('KnowledgeIndexStore 向量检索能取回正文（取值不一致时正文恒为空）', () => {
    const store = new KnowledgeIndexStore('base-vector-tt');
    const out = store.search({
      query: '',
      mode: 'vector',
      topK: 5,
      queryVector: new Float32Array([1, 0]),
    });

    expect(out).toEqual([{ unitId: 'u1', body: '示例正文', score: 1 }]);
  });
});
