// info 知识库搜索服务单元测试
// info mock 所有外部依赖

jest.mock('../../../../nodeServer/store/ai/knowledge', () => ({
  AIKnowledgeStore: {
    getKnowledgeDetail: jest.fn(),
    getKnowledgeList: jest.fn(),
    getAllChunksByBaseId: jest.fn(),
    getItemsByBaseId: jest.fn(),
  },
}));

jest.mock('../KnowledgeIndexStore', () => ({
  KnowledgeIndexStore: jest.fn().mockImplementation(() => ({
    getAllVectors: jest.fn().mockReturnValue([
      { chunkId: 'chunk-1', vector: new Float32Array([0.1, 0.2, 0.3]) },
      { chunkId: 'chunk-2', vector: new Float32Array([0.4, 0.5, 0.6]) },
    ]),
    close: jest.fn(),
  })),
}));

jest.mock('../BM25', () => ({
  BM25: jest.fn().mockImplementation(() => ({
    score: jest.fn().mockReturnValue([0.8, 0.3, 0.1]),
  })),
}));

jest.mock('../KnowledgeRerankService', () => ({
  knowledgeRerankService: {
    rerank: jest.fn().mockResolvedValue({
      results: [
        { index: 0, score: 0.9 },
        { index: 1, score: 0.5 },
      ],
      rerankApplied: true,
    }),
  },
}));

import { AIKnowledgeStore } from '../../../../nodeServer/store/ai/knowledge';
import { KnowledgeSearchService } from '../KnowledgeSearchService';

describe('KnowledgeSearchService', () => {
  const mockBase = {
    id: 1,
    name: '测试知识库',
    description: '测试',
    rootPath: '/tmp/test',
    createTime: Date.now(),
    updateTime: Date.now(),
    chunkSize: 1024,
    chunkOverlap: 200,
    embeddingModelId: 'openai/text-embedding-3-small',
    dimensions: 1536,
    rerankModelId: 'cohere/rerank-v2',
    threshold: 0,
    documentCount: 5,
    searchMode: 'hybrid' as const,
    hybridAlpha: 0.7,
    status: 'completed' as const,
  };

  const mockChunks = [
    { id: 'chunk-1', itemId: 'item-1', content: '苹果是一种很好吃的水果', tokenCount: 10, chunkIndex: 0, metadata: '{}' },
    { id: 'chunk-2', itemId: 'item-2', content: '香蕉也是一种水果', tokenCount: 8, chunkIndex: 0, metadata: '{}' },
  ];

  const mockItems = [
    { id: 'item-1', baseId: 1, type: 'file' as const, path: '/tmp/a.md', name: 'a.md', status: 'completed' as const, chunkCount: 1, createdAt: Date.now(), updatedAt: Date.now() },
    { id: 'item-2', baseId: 1, type: 'file' as const, path: '/tmp/b.md', name: 'b.md', status: 'completed' as const, chunkCount: 1, createdAt: Date.now(), updatedAt: Date.now() },
  ];

  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe('findKnowledgeBase', () => {
    test('应该根据名称模糊匹配知识库', async () => {
      (AIKnowledgeStore.getKnowledgeList as jest.Mock).mockResolvedValue({
        list: [mockBase],
      });

      const result = await KnowledgeSearchService.findKnowledgeBase('测试');

      expect(result).not.toBeNull();
      expect(result?.id).toBe(1);
    });

    test('没有匹配的知识库应该返回 null', async () => {
      (AIKnowledgeStore.getKnowledgeList as jest.Mock).mockResolvedValue({
        list: [mockBase],
      });

      const result = await KnowledgeSearchService.findKnowledgeBase('不存在的知识库');

      expect(result).toBeNull();
    });
  });

  describe('getIndexedKnowledgeBases', () => {
    test('应该只返回已完成的知识库', async () => {
      (AIKnowledgeStore.getKnowledgeList as jest.Mock).mockResolvedValue({
        list: [
          mockBase,
          { ...mockBase, id: 2, name: '未完成', status: 'failed' },
        ],
      });

      const result = await KnowledgeSearchService.getIndexedKnowledgeBases();

      expect(result).toHaveLength(1);
      expect(result[0].id).toBe(1);
    });
  });

  describe('search', () => {
    test('知识库不存在时返回空数组', async () => {
      (AIKnowledgeStore.getKnowledgeDetail as jest.Mock).mockResolvedValue(null);

      const result = await KnowledgeSearchService.search({
        query: '苹果',
        knowledgeBaseId: 999,
      });

      expect(result).toEqual([]);
    });

    test('hybrid 模式应返回混合搜索结果', async () => {
      (AIKnowledgeStore.getKnowledgeDetail as jest.Mock).mockResolvedValue(mockBase);
      (AIKnowledgeStore.getAllChunksByBaseId as jest.Mock).mockResolvedValue(mockChunks);
      (AIKnowledgeStore.getItemsByBaseId as jest.Mock).mockResolvedValue(mockItems);

      const result = await KnowledgeSearchService.search({
        query: '苹果',
        knowledgeBaseId: 1,
        queryVector: [0.1, 0.2, 0.3],
      });

      expect(result.length).toBeGreaterThan(0);
      expect(result[0]).toHaveProperty('chunkId');
      expect(result[0]).toHaveProperty('score');
      expect(result[0]).toHaveProperty('scoreKind');
      expect(result[0]).toHaveProperty('rank');
    });

    test('keyword 模式应返回关键词搜索结果', async () => {
      const keywordBase = { ...mockBase, searchMode: 'keyword' as const, embeddingModelId: undefined };
      (AIKnowledgeStore.getKnowledgeDetail as jest.Mock).mockResolvedValue(keywordBase);
      (AIKnowledgeStore.getAllChunksByBaseId as jest.Mock).mockResolvedValue(mockChunks);
      (AIKnowledgeStore.getItemsByBaseId as jest.Mock).mockResolvedValue(mockItems);

      const result = await KnowledgeSearchService.search({
        query: '水果',
        knowledgeBaseId: 1,
      });

      expect(result.length).toBeGreaterThan(0);
    });
  });
});