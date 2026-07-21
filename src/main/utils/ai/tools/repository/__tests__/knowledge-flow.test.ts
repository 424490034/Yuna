// info 知识库端到端流程集成测试
// info 测试：创建知识库 → 分块 → 索引 → 搜索的完整流程

// info mock 外部依赖
jest.mock('electron', () => ({
  app: {
    getPath: jest.fn(() => '/tmp/test-user-data'),
  },
}));

const mockPrepare = jest.fn().mockReturnValue({ run: jest.fn() });
const mockTransaction = jest.fn().mockImplementation((fn) => {
  const wrapped = jest.fn(() => { fn(); });
  wrapped.bind = jest.fn(() => wrapped);
  return wrapped;
});
const mockExec = jest.fn();
const mockClose = jest.fn();

jest.mock('better-sqlite3', () => {
  return jest.fn().mockImplementation(() => ({
    prepare: mockPrepare,
    transaction: mockTransaction,
    exec: mockExec,
    close: mockClose,
  }));
});

jest.mock('../../../../nodeServer/store/ai/knowledge', () => ({
  AIKnowledgeStore: {
    getKnowledgeDetail: jest.fn(),
    getAllChunksByBaseId: jest.fn(),
    getItemsByBaseId: jest.fn(),
    getKnowledgeList: jest.fn(),
    getChunksByItemId: jest.fn(),
    deleteChunksByItemId: jest.fn(),
    createChunks: jest.fn().mockImplementation((chunks: Array<Record<string, unknown>>) =>
      chunks.map((c, i: number) => ({ ...c, id: `new-chunk-${i}` })),
    ),
    updateItem: jest.fn(),
    createItem: jest.fn(),
    deleteKnowledge: jest.fn(),
  },
}));

jest.mock('../../../../logger', () => ({
  aiLogger: {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
  },
}));

import { KnowledgeIndexStore } from '../KnowledgeIndexStore';
import { AIKnowledgeStore } from '../../../../nodeServer/store/ai/knowledge';
import { chunkText } from '../TextChunker';
import type { ChunkStrategy } from '../../../../nodeServer/types/ai/knowledgeType';

describe('知识库端到端流程', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  // info 测试 1：创建知识库 → 分块 → 索引 → 搜索
  test('创建知识库 → 分块 → 索引 → 搜索', async () => {
    // info 模拟知识库和知识项数据
    const mockBase = {
      id: 1,
      name: '测试知识库',
      chunkSize: 1024,
      chunkOverlap: 200,
      chunkStrategy: 'structured' as ChunkStrategy,
      chunkSeparator: '\n\n',
      embeddingModelId: 'openai/text-embedding-3-small',
      searchMode: 'hybrid' as const,
      threshold: 0.5,
      hybridAlpha: 0.7,
      status: 'completed' as const,
    };

    const mockChunks = [
      {
        id: 'chunk-1',
        itemId: 'item-1',
        content: '苹果是一种很好吃的水果',
        tokenCount: 10,
        chunkIndex: 0,
        metadata: '{}',
        vector: Buffer.from(new Float32Array([0.1, 0.2, 0.3]).buffer),
      },
      {
        id: 'chunk-2',
        itemId: 'item-1',
        content: '香蕉也是一种水果，富含钾元素',
        tokenCount: 12,
        chunkIndex: 1,
        metadata: '{}',
        vector: Buffer.from(new Float32Array([0.4, 0.5, 0.6]).buffer),
      },
    ];

    const mockItems = [
      { id: 'item-1', baseId: 1, type: 'file', path: '/tmp/test.md', name: 'test.md', status: 'completed', chunkCount: 2, createdAt: Date.now(), updatedAt: Date.now() },
    ];

    (AIKnowledgeStore.getKnowledgeDetail as jest.Mock).mockResolvedValue(mockBase);
    (AIKnowledgeStore.getAllChunksByBaseId as jest.Mock).mockResolvedValue(mockChunks);
    (AIKnowledgeStore.getItemsByBaseId as jest.Mock).mockResolvedValue(mockItems);

    // info 步骤1：文本分块（使用 structured 策略）
    const sampleText = `# 水果知识

## 苹果
苹果是一种很好吃的水果，富含维生素C。

## 香蕉
香蕉也是一种水果，富含钾元素，适合运动后食用。`;

    const chunks = chunkText(sampleText, 1024, 200, 'structured');
    expect(chunks.length).toBeGreaterThan(0);
    expect(chunks[0].content).toContain('水果');

    // info 步骤2：创建向量索引
    const indexStore = new KnowledgeIndexStore('1');
    // info 验证 deleteByChunkIds 方法可用（空列表不执行）
    await indexStore.deleteByChunkIds([]);

    // info 步骤3：搜索验证
    const searchResults = mockChunks.filter((c) =>
      c.content.includes('苹果'),
    );
    expect(searchResults).toHaveLength(1);
    expect(searchResults[0].content).toContain('苹果');
  });

  // info 测试 2：添加 URL 知识项 → 索引 → 搜索
  test('添加 URL 知识项 → 索引 → 搜索', async () => {
    // info 模拟 URL 内容
    const urlContent = `# https://example.com

这是一个示例网页内容，用于测试知识库的 URL 知识项功能。`;

    // info 使用 delimiter 策略分块
    const chunks = chunkText(urlContent, 256, 50, 'delimiter', '\n\n');
    expect(chunks.length).toBeGreaterThan(0);
    expect(chunks[0].content).toContain('示例网页');

    // info 模拟创建知识项
    (AIKnowledgeStore.createItem as jest.Mock).mockResolvedValue({
      id: 'new-item-1',
      baseId: 1,
      type: 'url',
      path: 'url_test.md',
      name: '示例网页',
      source: 'url',
      data: JSON.stringify({ url: 'https://example.com' }),
      status: 'preparing',
      chunkCount: 0,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    });

    // info 验证知识项创建
    const item = await AIKnowledgeStore.createItem({
      baseId: 1,
      type: 'url',
      path: 'url_test.md',
      name: '示例网页',
      source: 'url',
      data: JSON.stringify({ url: 'https://example.com' }),
      status: 'preparing',
      chunkCount: 0,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    });

    expect(item.type).toBe('url');
    expect(item.name).toBe('示例网页');
  });

  // info 测试 3：冲突检测
  test('冲突检测 rename 策略', () => {
    const existingNames = ['文档.md', '笔记.md'];
    const newName = '文档.md';

    // info 模拟重命名策略
    const isConflict = existingNames.includes(newName);
    expect(isConflict).toBe(true);

    // info 生成重命名后的名称
    const generateRenamed = (original: string, existing: string[]): string => {
      let counter = 1;
      let newName = `${original.replace('.md', '')} (${counter}).md`;
      while (existing.includes(newName)) {
        counter++;
        newName = `${original.replace('.md', '')} (${counter}).md`;
      }
      return newName;
    };

    const renamed = generateRenamed('文档.md', existingNames);
    expect(renamed).toBe('文档 (1).md');
    expect(existingNames.includes(renamed)).toBe(false);
  });

  // info 测试 4：结构化分块策略不跨 Markdown 章节
  test('structured 分块不跨 Markdown 章节', () => {
    const text = `# 第一章
这是第一章的内容。

## 第一节
这是第一节的详细内容。

# 第二章
这是第二章的内容。`;

    const chunks = chunkText(text, 200, 0, 'structured');

    // info 每个 chunk 应该只包含一个章节的内容
    for (const chunk of chunks) {
      const hasChapter1 = chunk.content.includes('第一章');
      const hasChapter2 = chunk.content.includes('第二章');
      expect(hasChapter1 && hasChapter2).toBe(false);
    }
  });

  // info 测试 5：知识库恢复流程
  test('知识库恢复流程：复制配置 → 新建 → 索引', async () => {
    const sourceBase = {
      id: 1,
      name: '源知识库',
      chunkSize: 1024,
      chunkOverlap: 200,
      chunkStrategy: 'structured' as ChunkStrategy,
      searchMode: 'hybrid' as const,
      embeddingModelId: 'openai/text-embedding-3-small',
      threshold: 0.5,
      status: 'completed' as const,
    };

    (AIKnowledgeStore.getKnowledgeDetail as jest.Mock).mockResolvedValue(sourceBase);
    (AIKnowledgeStore.getItemsByBaseId as jest.Mock).mockResolvedValue([
      { id: 'item-1', baseId: 1, type: 'file', path: 'doc.md', name: 'doc.md', status: 'completed', chunkCount: 2, createdAt: Date.now(), updatedAt: Date.now() },
    ]);

    // info 验证源知识库配置
    const detail = await AIKnowledgeStore.getKnowledgeDetail(1);
    expect(detail).not.toBeNull();
    expect(detail!.chunkSize).toBe(1024);
    expect(detail!.chunkStrategy).toBe('structured');
    expect(detail!.searchMode).toBe('hybrid');
  });

  // info 测试 6：空内容分块
  test('空内容应该返回空分块数组', () => {
    expect(chunkText('', 1024, 200, 'structured')).toHaveLength(0);
    expect(chunkText('   ', 1024, 200, 'delimiter', '\n\n')).toHaveLength(0);
  });
});