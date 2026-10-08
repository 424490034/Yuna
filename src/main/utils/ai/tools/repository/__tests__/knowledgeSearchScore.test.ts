/**
 * KnowledgeSearchService 检索分数量纲一致性测试
 *
 * 背景：检索有三条回退路径（FTS5 bm25 / LIKE / 自研 BM25），
 * 若各路径分数量纲不一致，同一阈值在不同路径下的过滤强度就不同，
 * 会表现为「某些查询恒空、某些查询恒过」的不一致行为。
 * 本套件锁定对外输出的分数恒落在 (0, 1]，
 * 并锁定阈值只作用于 relevance（向量余弦）分数，ranking 分数不被阈值过滤。
 */

jest.mock('../../../../nodeServer/store/ai/knowledge', () => ({
  AIKnowledgeStore: {
    getKnowledgeDetail: jest.fn(),
    getAllChunksByBaseId: jest.fn(),
    getItemsByBaseId: jest.fn(),
    getChunksByUnitIds: jest.fn(),
  },
}));

// info 索引缓存不可用 → fts5Search 抛错返回空 → 必然降级到 keywordSearch
jest.mock('../KnowledgeIndexStoreCache', () => ({
  knowledgeIndexStoreCache: {
    get: jest.fn(() => {
      throw new Error('index store unavailable');
    }),
  },
}));

// info 自研 BM25 返回未归一化的多词元累加和（真实量级可远大于 1）
let bm25Scores: number[] = [];
jest.mock('../BM25', () => ({
  BM25: jest.fn().mockImplementation(() => ({
    score: jest.fn(() => bm25Scores),
  })),
}));

jest.mock('../KnowledgeRerankService', () => ({
  knowledgeRerankService: { rerank: jest.fn() },
}));

import { AIKnowledgeStore } from '../../../../nodeServer/store/ai/knowledge';
import { KnowledgeSearchService } from '../KnowledgeSearchService';

describe('KnowledgeSearchService 分数量纲一致性', () => {
  const base = {
    id: 1,
    name: '测试库',
    description: '',
    rootPath: '/tmp/t',
    createTime: 0,
    updateTime: 0,
    chunkSize: 1024,
    chunkOverlap: 200,
    rerankModelId: undefined,
    // info threshold 保持 0，确保断言的是分数本身而非过滤后的残留
    threshold: 0,
    documentCount: 3,
    searchMode: 'keyword' as const,
    hybridAlpha: 0.7,
    status: 'completed' as const,
  };

  const chunks = [
    { id: 'c1', itemId: 'i1', content: '甲文档内容', tokenCount: 5, chunkIndex: 0, metadata: '{}' },
    { id: 'c2', itemId: 'i2', content: '乙文档内容', tokenCount: 5, chunkIndex: 0, metadata: '{}' },
    { id: 'c3', itemId: 'i3', content: '丙文档内容', tokenCount: 5, chunkIndex: 0, metadata: '{}' },
  ];

  const items = [
    { id: 'i1', baseId: 1, type: 'file' as const, path: '/a.md', name: 'a.md', status: 'completed' as const, chunkCount: 1, createdAt: 0, updatedAt: 0 },
    { id: 'i2', baseId: 1, type: 'file' as const, path: '/b.md', name: 'b.md', status: 'completed' as const, chunkCount: 1, createdAt: 0, updatedAt: 0 },
    { id: 'i3', baseId: 1, type: 'file' as const, path: '/c.md', name: 'c.md', status: 'completed' as const, chunkCount: 1, createdAt: 0, updatedAt: 0 },
  ];

  beforeEach(() => {
    jest.clearAllMocks();
    bm25Scores = [];
    (AIKnowledgeStore.getKnowledgeDetail as jest.Mock).mockResolvedValue(base);
    (AIKnowledgeStore.getAllChunksByBaseId as jest.Mock).mockResolvedValue(chunks);
    (AIKnowledgeStore.getItemsByBaseId as jest.Mock).mockResolvedValue(items);
  });

  const search = (query: string) =>
    KnowledgeSearchService.search({ query, knowledgeBaseId: 1, topK: 5 });

  it('BM25 原始分远大于 1 时，输出分数仍落在 (0, 1]（量纲统一）', async () => {
    bm25Scores = [8.3225, 4.1, 0];
    const out = await search('灰度 回滚 验收');

    expect(out.length).toBeGreaterThan(0);
    for (const r of out) {
      expect(r.score).toBeGreaterThan(0);
      expect(r.score).toBeLessThanOrEqual(1);
    }
  });

  it('归一后最高分恒为 1（保证唯一/最优命中不被常规阈值误杀）', async () => {
    bm25Scores = [8.3225, 4.1, 0];
    const out = await search('灰度 回滚');
    expect(out[0].score).toBe(1);
  });

  it('归一保序：原始分高的结果归一后仍更高', async () => {
    bm25Scores = [4.1, 8.3225, 0];
    const out = await search('灰度 回滚');

    // info BM25 最大值对应首位
    expect(out[0].itemName).toBe('b.md');
    expect(out[0].score).toBeGreaterThan(out[1].score);
  });

  it('原始分为 0 的文档不进入结果（未命中不占位）', async () => {
    bm25Scores = [8.3, 0, 0];
    const out = await search('灰度');
    expect(out).toHaveLength(1);
  });

  it('ranking 分数（关键词模式）不受相似度阈值过滤，弱命中仍返回', async () => {
    bm25Scores = [8.3, 0.1, 0];
    (AIKnowledgeStore.getKnowledgeDetail as jest.Mock).mockResolvedValue({
      ...base,
      threshold: 0.5,
    });

    const out = await search('灰度 回滚');
    // info 归一后第二条 ≈0.012，远低于阈值 0.5；ranking 分数与相似度阈值量纲不同，
    // info 据此过滤会造成「有文档却检索不出内容」，故阈值只作用于 relevance 分数
    expect(out).toHaveLength(2);
    expect(out[0].score).toBe(1);
    expect(out.every((r) => r.scoreKind === 'ranking')).toBe(true);
  });

  it('全部原始分为 0 时返回空（无命中不产出虚假满分）', async () => {
    bm25Scores = [0, 0, 0];
    const out = await search('不存在的词');
    expect(out).toEqual([]);
  });

  it('负分（异常数据）不污染输出', async () => {
    bm25Scores = [5, -3, 0];
    const out = await search('灰度');
    for (const r of out) {
      expect(Number.isFinite(r.score)).toBe(true);
      expect(r.score).toBeGreaterThan(0);
      expect(r.score).toBeLessThanOrEqual(1);
    }
  });
});