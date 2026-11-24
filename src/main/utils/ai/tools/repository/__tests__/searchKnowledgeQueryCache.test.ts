/**
 * @jest-environment node
 */
// info 知识库查询结果缓存单测：按 query+索引版本失效、有界、命中不重复向量化/检索
const mockIndexVersion = { value: 1 };

jest.mock('../../../../logger', () => ({
  aiLogger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}));

jest.mock('../KnowledgeSearchService', () => ({
  KnowledgeSearchService: {
    getIndexedKnowledgeBases: jest.fn(),
    findKnowledgeBase: jest.fn(),
    search: jest.fn(),
  },
}));

jest.mock('../EmbeddingService', () => ({
  EmbeddingService: { generateEmbedding: jest.fn() },
}));

jest.mock('../KnowledgeIndexStoreCache', () => ({
  knowledgeIndexStoreCache: {
    get: jest.fn(() => ({ getIndexVersion: () => mockIndexVersion.value })),
  },
}));

import { KnowledgeSearchService } from '../KnowledgeSearchService';
import { EmbeddingService } from '../EmbeddingService';
import { searchKnowledge } from '../searchKnowledge';
import { knowledgeSearchQueryCache } from '../knowledgeQueryCache';

// info 构造知识库返回
const base = {
  id: 1,
  name: '默认库',
  searchMode: 'hybrid' as const,
  embeddingModelId: 'local-embedding/qwen',
  updateTime: 100,
};

// info 构造搜索结果
const makeResult = (chunkId: string) => ({
  chunkId,
  content: `content-${chunkId}`,
  score: 1,
  scoreKind: 'ranking' as const,
  rank: 1,
  itemName: 'item',
  itemPath: 'path',
  knowledgeBaseName: '默认库',
  baseId: 1,
  itemId: 'item-1',
});

// info 调用工具并收窄返回值
const runTool = async (query: string) =>
  (await searchKnowledge.execute({ query, topK: 5 })) as {
    query: string;
    results?: Array<{ chunkId: string }>;
    error?: string;
  };

describe('searchKnowledge 查询结果缓存', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    knowledgeSearchQueryCache.clear();
    mockIndexVersion.value = 1;
    (KnowledgeSearchService.getIndexedKnowledgeBases as jest.Mock).mockResolvedValue([base]);
    (KnowledgeSearchService.search as jest.Mock).mockResolvedValue([makeResult('c1')]);
    (EmbeddingService.generateEmbedding as jest.Mock).mockResolvedValue([0.1, 0.2]);
  });

  it('相同 query 与索引版本命中缓存，不重复向量化与检索', async () => {
    const first = await runTool('相同查询');
    const second = await runTool('相同查询');

    expect(KnowledgeSearchService.search).toHaveBeenCalledTimes(1);
    expect(EmbeddingService.generateEmbedding).toHaveBeenCalledTimes(1);
    expect(second.results).toEqual(first.results);
    // info 返回副本，外部修改不污染缓存
    expect(second.results).not.toBe(first.results);
  });

  it('索引版本变化后缓存失效并重算', async () => {
    await runTool('版本查询');
    mockIndexVersion.value = 2;
    await runTool('版本查询');

    expect(KnowledgeSearchService.search).toHaveBeenCalledTimes(2);
    expect(EmbeddingService.generateEmbedding).toHaveBeenCalledTimes(2);
  });

  it('不同 query 不共享缓存', async () => {
    await runTool('查询甲');
    await runTool('查询乙');
    expect(KnowledgeSearchService.search).toHaveBeenCalledTimes(2);
  });

  it('失败结果不写缓存，下次查询仍会重试', async () => {
    (KnowledgeSearchService.search as jest.Mock)
      .mockRejectedValueOnce(new Error('索引暂不可用'))
      .mockResolvedValueOnce([makeResult('c2')]);

    const failed = await runTool('失败查询');
    expect(failed.error).toContain('索引暂不可用');

    const retried = await runTool('失败查询');
    expect(retried.results?.[0].chunkId).toBe('c2');
    expect(KnowledgeSearchService.search).toHaveBeenCalledTimes(2);
  });

  it('缓存条目数有界', () => {
    expect(knowledgeSearchQueryCache.size).toBeLessThanOrEqual(128);
  });
});
