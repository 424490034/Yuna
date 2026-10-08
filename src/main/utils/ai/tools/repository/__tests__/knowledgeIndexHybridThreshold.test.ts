/**
 * KnowledgeIndexStore 混合检索的分数量纲回归测试
 *
 * 背景：混合检索输出的是 RRF 融合分（排名倒数，量级 ≈0.005~0.017），
 * 曾按「相似度阈值」对融合前候选过滤、且默认阈值 0.5，
 * 结果是默认配置下混合检索恒空 —— 用户侧表现为
 * 「知识库里有文档却检索不出内容」。
 *
 * 正确语义：索引层不承担阈值过滤；ranking 分数一律全量返回，由上层按 scoreKind 决定。
 */

jest.mock('electron', () => ({
  app: { getPath: jest.fn(() => '/tmp/test-user-data-index-hybrid') },
}));

// info 按调用次序返回的 bm25 查询结果队列
let bm25Responses: Array<Array<{ unit_id: string; body: string; score: number }>> = [];

const mockPrepare = jest.fn((sql: string) => ({
  all: jest.fn(() => {
    if (/bm25\s*\(/i.test(sql)) {
      return bm25Responses.shift() ?? [];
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

import { KnowledgeIndexStore } from '../KnowledgeIndexStore';

describe('KnowledgeIndexStore 混合检索分数量纲', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    bm25Responses = [];
  });

  it('融合结果是 RRF 量级（远小于 0.5），默认配置下不会被清空', () => {
    bm25Responses = [
      [
        { unit_id: 'hit-1', body: '灰度发布流程', score: -12 },
        { unit_id: 'hit-2', body: '灰度回滚方案', score: -6 },
      ],
    ];

    const out = new KnowledgeIndexStore('base-hybrid-effect').search({
      query: '灰度',
      mode: 'hybrid',
      topK: 5,
    });

    expect(out).toHaveLength(2);
    for (const item of out) {
      expect(item.score).toBeGreaterThan(0);
      expect(item.score).toBeLessThan(0.05);
    }
  });

  it('弱相关候选同样保留（阈值不作用于 ranking 分数）', () => {
    bm25Responses = [
      [
        { unit_id: 'strong', body: '强命中', score: -10 },
        { unit_id: 'weak', body: '弱命中', score: -1 },
      ],
    ];

    const out = new KnowledgeIndexStore('base-hybrid-keep').search({
      query: '灰度',
      mode: 'hybrid',
      topK: 5,
    });

    expect(out.map((item) => item.unitId).sort()).toEqual(['strong', 'weak']);
  });

  it('融合结果按分数降序返回并受 topK 限制', () => {
    bm25Responses = [
      [
        { unit_id: 'u-1', body: '第一', score: -9 },
        { unit_id: 'u-2', body: '第二', score: -3 },
        { unit_id: 'u-3', body: '第三', score: -1 },
      ],
    ];

    const out = new KnowledgeIndexStore('base-hybrid-topk').search({
      query: '灰度',
      mode: 'hybrid',
      topK: 2,
    });

    expect(out).toHaveLength(2);
    expect(out[0].score).toBeGreaterThanOrEqual(out[1].score);
  });

  it('无命中时返回空数组（不伪造结果）', () => {
    bm25Responses = [[]];

    const out = new KnowledgeIndexStore('base-hybrid-empty').search({
      query: '不存在的词',
      mode: 'hybrid',
      topK: 5,
    });

    expect(out).toEqual([]);
  });
});
