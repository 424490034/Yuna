/**
 * KnowledgeSearchService 阈值语义回归测试
 *
 * 背景：知识库默认 searchMode='hybrid' 且历史默认 threshold=0.5。
 * 服务层曾把 RRF 融合分（量级 ≈0.016）直接与阈值 0.5 比较并过滤，
 * 使默认配置下的混合检索恒空 —— 用户侧表现为
 * 「知识库里有文档却检索不出内容」。
 *
 * 正确语义（按 scoreKind）：
 * - relevance（向量余弦）才受 threshold 约束；
 * - ranking（BM25 / RRF 融合分）不受 threshold 约束，由 topK + rerank + MMR 控制。
 */

jest.mock('../../../../nodeServer/store/ai/knowledge', () => ({
  AIKnowledgeStore: {
    getKnowledgeDetail: jest.fn(),
    getChunksByUnitIds: jest.fn(),
    getItemsByIds: jest.fn(),
    getItemsByBaseId: jest.fn(),
    getAllChunksByBaseId: jest.fn(),
  },
}));

// info 索引层返回的候选（hybrid 时是 RRF 融合分，vector 时是余弦相似度）
let indexSearchResult: Array<{ unitId: string; body: string; score: number }> = [];
const indexSearch = jest.fn((..._args: unknown[]) => indexSearchResult);

jest.mock('../KnowledgeIndexStoreCache', () => ({
  knowledgeIndexStoreCache: {
    get: jest.fn(() => ({ search: indexSearch })),
  },
}));

jest.mock('../KnowledgeRerankService', () => ({
  knowledgeRerankService: { rerank: jest.fn() },
}));

import { AIKnowledgeStore } from '../../../../nodeServer/store/ai/knowledge';
import { KnowledgeSearchService } from '../KnowledgeSearchService';

describe('KnowledgeSearchService 阈值语义', () => {
  const base = {
    id: 1,
    name: '测试库',
    description: '',
    rootPath: '/tmp/t',
    createTime: 0,
    updateTime: 0,
    chunkSize: 1024,
    chunkOverlap: 200,
    embeddingModelId: 'local-embedding/qwen3',
    threshold: 0.5,
    documentCount: 5,
    searchMode: 'hybrid' as const,
    hybridAlpha: 0.7,
    status: 'completed' as const,
  };

  const chunks = [
    {
      id: 'c1',
      itemId: 'i1',
      content: '苹果是一种水果',
      tokenCount: 8,
      chunkIndex: 0,
      metadata: '{}',
    },
  ];

  const items = [
    {
      id: 'i1',
      baseId: 1,
      type: 'file' as const,
      path: '/tmp/a.md',
      name: 'a.md',
      status: 'completed' as const,
      chunkCount: 1,
      createdAt: 0,
      updatedAt: 0,
    },
  ];

  beforeEach(() => {
    jest.clearAllMocks();
    indexSearchResult = [];
    (AIKnowledgeStore.getKnowledgeDetail as jest.Mock).mockResolvedValue(base);
    (AIKnowledgeStore.getChunksByUnitIds as jest.Mock).mockResolvedValue(chunks);
    (AIKnowledgeStore.getItemsByIds as jest.Mock).mockResolvedValue(items);
    (AIKnowledgeStore.getItemsByBaseId as jest.Mock).mockResolvedValue(items);
  });

  it('阈值 0.5 下混合检索仍返回结果（融合分不被阈值比较）', async () => {
    // info RRF 融合分真实量级：1/61 ≈ 0.0164
    indexSearchResult = [{ unitId: 'c1', body: '苹果是一种水果', score: 0.0164 }];

    const out = await KnowledgeSearchService.search({
      query: '苹果',
      knowledgeBaseId: 1,
      queryVector: [0.1, 0.2, 0.3],
      topK: 5,
    });

    expect(out.length).toBeGreaterThan(0);
    expect(out[0].score).toBeLessThan(0.05);
    // info 阈值不再下发给索引层做候选过滤
    const searchArg = indexSearch.mock.calls[0][0] as Record<string, unknown>;
    expect(Object.prototype.hasOwnProperty.call(searchArg, 'threshold')).toBe(false);
  });

  it('关键词模式（ranking 分数）不受阈值过滤', async () => {
    (AIKnowledgeStore.getKnowledgeDetail as jest.Mock).mockResolvedValue({
      ...base,
      searchMode: 'keyword' as const,
    });
    // info 归一化后的 BM25 相对分只有 0.05，远低于阈值 0.5
    indexSearchResult = [{ unitId: 'c1', body: '苹果是一种水果', score: 0.05 }];

    const out = await KnowledgeSearchService.search({
      query: '苹果',
      knowledgeBaseId: 1,
      topK: 5,
    });

    expect(out).toHaveLength(1);
  });

  it('向量模式仍按相似度阈值过滤（relevance 语义保持不变）', async () => {
    (AIKnowledgeStore.getKnowledgeDetail as jest.Mock).mockResolvedValue({
      ...base,
      searchMode: 'vector' as const,
    });
    // info 余弦相似度 0.2 < 阈值 0.5，应被过滤
    indexSearchResult = [{ unitId: 'c1', body: '苹果是一种水果', score: 0.2 }];

    const out = await KnowledgeSearchService.search({
      query: '苹果',
      knowledgeBaseId: 1,
      queryVector: [0.1, 0.2, 0.3],
      topK: 5,
    });

    expect(out).toEqual([]);
  });

  it('向量模式相似度达标时正常返回（阈值不误杀）', async () => {
    (AIKnowledgeStore.getKnowledgeDetail as jest.Mock).mockResolvedValue({
      ...base,
      searchMode: 'vector' as const,
    });
    indexSearchResult = [{ unitId: 'c1', body: '苹果是一种水果', score: 0.82 }];

    const out = await KnowledgeSearchService.search({
      query: '苹果',
      knowledgeBaseId: 1,
      queryVector: [0.1, 0.2, 0.3],
      topK: 5,
    });

    expect(out).toHaveLength(1);
    expect(out[0].score).toBeCloseTo(0.82, 5);
  });

  it('阈值 0 时不做任何过滤', async () => {
    (AIKnowledgeStore.getKnowledgeDetail as jest.Mock).mockResolvedValue({
      ...base,
      searchMode: 'vector' as const,
      threshold: 0,
    });
    indexSearchResult = [{ unitId: 'c1', body: '苹果是一种水果', score: 0.12 }];

    const out = await KnowledgeSearchService.search({
      query: '苹果',
      knowledgeBaseId: 1,
      queryVector: [0.1, 0.2, 0.3],
      topK: 5,
    });

    expect(out).toHaveLength(1);
  });
});
