/**
 * KnowledgeIndexStore.searchFts 缺陷回归测试
 *
 * 复现并锁定两个真实缺陷（缺一即回归）：
 * 1. `bm25(search_text_fts, 0.0, 0.0)` 两列权重全0，FTS5 表实际只有 `text` 一列，
 *    权重全 0 使 bm25 恒返回 0.0；叠加 bm25 本身是负值，
 *    传入下游后被 `score > 0` 判定压成 0，最终被阈值过滤 → 中文长查询零结果。
 * 2. 多词元查询用 AND 连接，要求所有词元同时精确命中，
 *    AND 无命中时直接跌到 LIKE 整串匹配，多词查询几乎必空 → 需降级 OR 扩召回。
 */

jest.mock('electron', () => ({
  app: { getPath: jest.fn(() => '/tmp/test-user-data-bm25') },
}));

// info 记录所有执行的 SQL 及其绑定参数（供断言权重与降级行为）
let executedQueries: Array<{ sql: string; params: unknown[] }> = [];
// info 按调用次序返回的 bm25 查询结果队列
let bm25Responses: Array<Array<{ unit_id: string; body: string; score: number }>> = [];
// info LIKE 查询固定返回空（隔离 FTS 行为）
let likeRowCount = 0;

const mockPrepare = jest.fn((sql: string) => {
  return {
    all: jest.fn((...params: unknown[]) => {
      executedQueries.push({ sql, params });
      if (/bm25\s*\(/i.test(sql)) {
        return bm25Responses.shift() ?? [];
      }
      if (/LIKE/i.test(sql)) {
        return Array.from({ length: likeRowCount }, (_, i) => ({
          unit_id: `like-unit-${i}`,
          body: `like body ${i}`,
        }));
      }
      return [];
    }),
    run: jest.fn(),
    get: jest.fn(() => ({ count: 0 })),
  };
});

jest.mock('better-sqlite3', () =>
  jest.fn().mockImplementation(() => ({
    prepare: mockPrepare,
    // info SqliteVecDriver 构造会调 loadExtension，此处不提供 → 触发 open() 内回退分支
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

/** 提取 bm25 权重参数：bm25(fts, w1, w2, ...) */
function extractBm25Weights(sql: string): number[] {
  const match = /bm25\s*\([^)]*\)/i.exec(sql);
  if (!match) return [];
  const inner = match[0].slice(match[0].indexOf('(') + 1, -1);
  return inner
    .split(',')
    .slice(1)
    .map((part) => Number(part.trim()))
    .filter((n) => Number.isFinite(n));
}

/** 取出所有 bm25 查询的 MATCH 参数（即实际下发的 FTS 匹配表达式） */
function bm25MatchExpressions(): string[] {
  return executedQueries
    .filter((q) => /bm25\s*\(/i.test(q.sql))
    .map((q) => String(q.params[0]));
}

describe('KnowledgeIndexStore.searchFts（bm25 打分缺陷回归）', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    executedQueries = [];
    bm25Responses = [];
    likeRowCount = 0;
  });

  it('bm25 权重不得全为 0（否则 FTS5 恒返回 0 分）', () => {
    bm25Responses = [[{ unit_id: 'u1', body: '正文', score: -5 }]];
    new KnowledgeIndexStore('base-w').search({ query: '灰度批次', mode: 'bm25', topK: 5 });

    const bm25Sql = executedQueries.find((q) => /bm25\s*\(/i.test(q.sql))?.sql;
    expect(bm25Sql).toBeDefined();
    const weights = extractBm25Weights(bm25Sql!);
    expect(weights.length).toBeGreaterThan(0);
    expect(weights.some((w) => w > 0)).toBe(true);
  });

  it('bm25 权重个数与 FTS 表列数一致（表仅 text 一列）', () => {
    bm25Responses = [[{ unit_id: 'u1', body: '正文', score: -5 }]];
    new KnowledgeIndexStore('base-cols').search({ query: '灰度批次', mode: 'bm25', topK: 5 });

    const bm25Sql = executedQueries.find((q) => /bm25\s*\(/i.test(q.sql))?.sql;
    expect(extractBm25Weights(bm25Sql!).length).toBe(1);
  });

  it('负分 bm25 归一为正分（下游阈值过滤依赖正值语义）', () => {
    bm25Responses = [
      [
        { unit_id: 'u-strong', body: '强命中', score: -10 },
        { unit_id: 'u-weak', body: '弱命中', score: -2 },
      ],
    ];
    const out = new KnowledgeIndexStore('base-pos').search({
      query: '灰度批次',
      mode: 'bm25',
      topK: 5,
    });

    expect(out).toHaveLength(2);
    expect(out.every((r) => r.score > 0)).toBe(true);
  });

  it('排序保持相关度降序（bm25 越负越相关，归一后分越高）', () => {
    bm25Responses = [
      [
        { unit_id: 'u-1st', body: 'a', score: -9 },
        { unit_id: 'u-2nd', body: 'b', score: -4 },
        { unit_id: 'u-3rd', body: 'c', score: -1 },
      ],
    ];
    const out = new KnowledgeIndexStore('base-order').search({
      query: '灰度批次',
      mode: 'bm25',
      topK: 5,
    });

    expect(out.map((r) => r.unitId)).toEqual(['u-1st', 'u-2nd', 'u-3rd']);
    expect(out[0].score).toBeGreaterThan(out[1].score);
    expect(out[1].score).toBeGreaterThan(out[2].score);
  });

  it('单条命中给满分 1（保证唯一命中不被常规阈值误杀）', () => {
    bm25Responses = [[{ unit_id: 'only', body: 'x', score: -3 }]];
    const out = new KnowledgeIndexStore('base-single').search({
      query: '灰度批次',
      mode: 'bm25',
      topK: 5,
    });
    expect(out[0].score).toBe(1);
  });

  it('多词元 AND 无命中时降级 OR 扩召回（而非直接跌到 LIKE 整串匹配）', () => {
    // info 第一次（AND）无结果，第二次（OR）有结果
    bm25Responses = [
      [],
      [
        { unit_id: 'or-hit', body: '含灰度', score: -6 },
        { unit_id: 'or-hit-2', body: '含回滚', score: -3 },
      ],
    ];
    const out = new KnowledgeIndexStore('base-or').search({
      query: '灰度 回滚',
      mode: 'bm25',
      topK: 5,
    });

    expect(out.map((r) => r.unitId)).toEqual(['or-hit', 'or-hit-2']);
    // info 先后以 AND、OR 两种匹配表达式各查一次
    const expressions = bm25MatchExpressions();
    expect(expressions).toHaveLength(2);
    expect(expressions[0]).toMatch(/\bAND\b/);
    expect(expressions[1]).toMatch(/\bOR\b/);
  });

  it('单词元查询不触发 OR 降级（无谓二次查询）', () => {
    bm25Responses = [[{ unit_id: 'u1', body: 'x', score: -4 }]];
    new KnowledgeIndexStore('base-single-token').search({
      query: '灰度批次间隔',
      mode: 'bm25',
      topK: 5,
    });
    expect(bm25MatchExpressions().length).toBe(1);
  });

  it('AND 与 OR 均无命中时才走 LIKE 回退', () => {
    bm25Responses = [[], []];
    likeRowCount = 2;
    const out = new KnowledgeIndexStore('base-like').search({
      query: '灰度 回滚',
      mode: 'bm25',
      topK: 5,
    });

    expect(out.map((r) => r.unitId)).toEqual(['like-unit-0', 'like-unit-1']);
    expect(executedQueries.some((q) => /LIKE/i.test(q.sql))).toBe(true);
  });

  it('bm25 查询抛错时不崩溃，降级 LIKE 回退', () => {
    // info 用非法列数模拟 FTS5 报错（如 trigram 无法索引短词元）
    mockPrepare.mockImplementationOnce(() => ({
      all: jest.fn(() => {
        throw new Error('fts5: syntax error');
      }),
      run: jest.fn(),
      get: jest.fn(() => ({ count: 0 })),
    }));
    likeRowCount = 1;

    const out = new KnowledgeIndexStore('base-throw').search({
      query: '灰度',
      mode: 'bm25',
      topK: 5,
    });
    expect(out.map((r) => r.unitId)).toEqual(['like-unit-0']);
  });

  it('hybrid 模式的 BM25 分支同样产出正分（RRF 排名依赖有序正分）', () => {
    bm25Responses = [
      [
        { unit_id: 'h-1', body: 'a', score: -8 },
        { unit_id: 'h-2', body: 'b', score: -2 },
      ],
    ];
    const out = new KnowledgeIndexStore('base-hybrid').search({
      query: '灰度批次',
      mode: 'hybrid',
      topK: 5,
    });
    expect(out.length).toBeGreaterThan(0);
    expect(out.every((r) => r.score > 0)).toBe(true);
  });

  it('按 materialId 过滤时保留过滤条件且分数语义不变', () => {
    bm25Responses = [[{ unit_id: 'm-1', body: 'x', score: -5 }]];
    const out = new KnowledgeIndexStore('base-material').search({
      query: '灰度批次',
      mode: 'bm25',
      topK: 5,
      materialId: 'material-7',
    });
    expect(out).toHaveLength(1);
    expect(out[0].score).toBe(1);
    const bm25Sql = executedQueries.find((q) => /bm25\s*\(/i.test(q.sql))?.sql;
    expect(bm25Sql).toMatch(/su\.material_id\s*=\s*\?/);
    // info materialId 作为绑定参数下发，不拼进 SQL 文本
    const bm25Params = executedQueries.find((q) => /bm25\s*\(/i.test(q.sql))?.params ?? [];
    expect(bm25Params).toContain('material-7');
  });

  it('空查询不触发任何 bm25 查询', () => {
    const out = new KnowledgeIndexStore('base-empty').search({
      query: '   ',
      mode: 'bm25',
      topK: 5,
    });
    expect(out).toEqual([]);
    expect(bm25MatchExpressions().length).toBe(0);
  });
});