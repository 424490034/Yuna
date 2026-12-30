/**
 * knowledgeToolEntry 单测：统一入口路由、参数校验、挂载范围限权、句柄读取与错误反馈。
 */
jest.mock('../../../../nodeServer/store/ai/knowledge', () => ({
  AIKnowledgeStore: {
    getKnowledgeDetail: jest.fn(),
    getItemById: jest.fn(),
    getItemsByBaseId: jest.fn(),
    getChunksByItemId: jest.fn(),
    getItemsByIds: jest.fn(),
  },
}));
jest.mock('../../../../ai/tools/repository/KnowledgeSearchService', () => ({
  KnowledgeSearchService: { search: jest.fn() },
}));
jest.mock('../../../../ai/tools/repository/EmbeddingService', () => ({
  EmbeddingService: { generateEmbedding: jest.fn() },
}));
jest.mock('../knowledgeMountService', () => ({
  resolveEffectiveMounts: jest.fn(),
}));

import { AIKnowledgeStore } from '../../../../nodeServer/store/ai/knowledge';
import { KnowledgeSearchService } from '../../../../ai/tools/repository/KnowledgeSearchService';
import { EmbeddingService } from '../../../../ai/tools/repository/EmbeddingService';
import { resolveEffectiveMounts } from '../knowledgeMountService';
import { createKnowledgeToolEntry } from '../knowledgeToolEntry';
import {
  clearKnowledgeTurnScope,
  setKnowledgeTurnScope,
} from '../knowledgeTurnScope';
import type { EffectiveKnowledgeMount } from '../knowledgeMountCore';

// info mock 引用
const getKnowledgeDetailMock = AIKnowledgeStore.getKnowledgeDetail as jest.Mock;
const getItemByIdMock = AIKnowledgeStore.getItemById as jest.Mock;
const getItemsByBaseIdMock = AIKnowledgeStore.getItemsByBaseId as jest.Mock;
const getChunksByItemIdMock = AIKnowledgeStore.getChunksByItemId as jest.Mock;
const getItemsByIdsMock = AIKnowledgeStore.getItemsByIds as jest.Mock;
const searchMock = KnowledgeSearchService.search as jest.Mock;
const embeddingMock = EmbeddingService.generateEmbedding as jest.Mock;
const resolveMountsMock = resolveEffectiveMounts as jest.Mock;

// info 构造有效挂载
function makeMount(overrides: Partial<EffectiveKnowledgeMount> = {}): EffectiveKnowledgeMount {
  return {
    knowledgeBaseId: 1,
    name: '部署规范',
    description: '生产 Docker 部署端口与发布流程',
    source: 'project',
    targetId: 'D:/proj',
    enabled: true,
    recallEnabled: true,
    writeMode: 'audit',
    extractionInstructions: '',
    ...overrides,
  };
}

// info 调用入口工具 execute 并解析 JSON
async function callTool(
  entry: ReturnType<typeof createKnowledgeToolEntry>,
  args: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  const executable = entry.tool as unknown as {
    execute: (input: unknown) => Promise<string>;
  };
  const raw = await executable.execute(args);
  return JSON.parse(raw) as Record<string, unknown>;
}

describe('knowledgeToolEntry', () => {
  const entry = createKnowledgeToolEntry({
    getContext: () => ({ threadId: 'thread-1', workspaceRoot: 'D:/proj' }),
  });

  beforeEach(() => {
    jest.clearAllMocks();
    clearKnowledgeTurnScope('thread-1');
    getItemsByIdsMock.mockResolvedValue([]);
    resolveMountsMock.mockResolvedValue([
      makeMount(),
      makeMount({ knowledgeBaseId: 2, name: '前端指南', description: 'React 组件与样式约定' }),
    ]);
    getKnowledgeDetailMock.mockResolvedValue({
      id: 1,
      name: '部署规范',
      status: 'completed',
      searchMode: 'hybrid',
      embeddingModelId: 'emb-1',
    });
    embeddingMock.mockResolvedValue([0.1, 0.2]);
  });

  it('list 返回操作目录，describe 返回参数 Schema，错误路由给出提示', async () => {
    const list = await callTool(entry, { action: 'list' });
    const operations = list.operations as Array<{ name: string }>;
    expect(operations.map((op) => op.name)).toEqual([
      'knowledge_base_search',
      'knowledge_search',
      'knowledge_grep',
      'knowledge_tree',
      'knowledge_read',
    ]);
    expect(await callTool(entry, { action: 'list', tool: 'knowledge_search' })).toHaveProperty('error');
    expect(await callTool(entry, { action: 'list', arguments: {} })).toHaveProperty('error');

    const describe = await callTool(entry, { action: 'describe', tool: 'knowledge_search' });
    expect(describe.name).toBe('knowledge_search');
    expect(JSON.stringify(describe.parameters)).toContain('"base"');
    expect(await callTool(entry, { action: 'describe' })).toHaveProperty('error');
    expect(await callTool(entry, { action: 'describe', tool: 'unknown' })).toHaveProperty('error');
    expect(await callTool(entry, { action: 'describe', tool: 'knowledge_search', arguments: {} })).toHaveProperty('error');
    expect(await callTool(entry, { action: 'call' })).toHaveProperty('error');
    expect(await callTool(entry, { action: 'call', tool: 'unknown' })).toHaveProperty('error');
  });

  it('knowledge_base_search 只按元数据匹配挂载库', async () => {
    const result = await callTool(entry, {
      action: 'call',
      tool: 'knowledge_base_search',
      arguments: { query: 'Docker 部署端口' },
    });
    const matches = result.matches as Array<{ knowledgeBaseId: number; name: string }>;
    expect(matches[0]).toMatchObject({ knowledgeBaseId: 1, name: '部署规范' });
    expect(result.next).toContain('knowledge_search');
    const empty = await callTool(entry, {
      action: 'call',
      tool: 'knowledge_base_search',
      arguments: { query: '完全无关' },
    });
    expect(empty.matches).toEqual([]);
  });

  it('knowledge_search 检索挂载库并签发句柄', async () => {
    searchMock.mockResolvedValue([
      {
        chunkId: 'chunk-1',
        content: '生产统一监听 3080 端口。',
        score: 0.91,
        scoreKind: 'relevance',
        rank: 1,
        itemName: 'docker.md',
        itemPath: 'ops/docker.md',
        knowledgeBaseName: '部署规范',
        baseId: 1,
        itemId: 'item-1',
      },
    ]);
    const result = await callTool(entry, {
      action: 'call',
      tool: 'knowledge_search',
      arguments: { query: '端口', base: '1', limit: 5 },
    });
    expect(searchMock).toHaveBeenCalledWith(
      expect.objectContaining({ knowledgeBaseId: 1, topK: 5, queryVector: [0.1, 0.2] }),
    );
    const results = result.results as Array<{ itemId: string; handle: string; score: number }>;
    expect(results[0]).toMatchObject({ itemId: 'item-1', score: 0.91 });
    expect(results[0]?.handle.startsWith('k1.')).toBe(true);
  });

  it('未挂载库搜索被拒绝；显式 @ 库仅本轮临时放行', async () => {
    resolveMountsMock.mockResolvedValue([makeMount({ knowledgeBaseId: 1 })]);
    const denied = await callTool(entry, {
      action: 'call',
      tool: 'knowledge_search',
      arguments: { query: '端口', base: '2' },
    });
    expect(String(denied.error)).toContain('不在本轮可召回挂载范围');

    setKnowledgeTurnScope('thread-1', { explicitBaseIds: [2] });
    resolveMountsMock.mockResolvedValue([
      makeMount({ knowledgeBaseId: 2, name: '前端指南', source: 'explicit', writeMode: 'none' }),
    ]);
    searchMock.mockResolvedValue([]);
    const allowed = await callTool(entry, {
      action: 'call',
      tool: 'knowledge_search',
      arguments: { query: '组件约定', base: '前端指南' },
    });
    expect(resolveMountsMock).toHaveBeenCalledWith(
      expect.objectContaining({ explicitBaseIds: [2], threadId: 'thread-1' }),
    );
    expect(allowed.message).toContain('No matches');
    clearKnowledgeTurnScope('thread-1');
  });

  it('knowledge_grep 与 knowledge_tree 受挂载范围限制并返回结果', async () => {
    getItemsByBaseIdMock.mockResolvedValue([
      { id: 'i1', baseId: 1, type: 'file', path: 'ops/docker.md', name: 'docker.md', status: 'completed', chunkCount: 2, createdAt: 1, updatedAt: 1 },
      { id: 'i2', baseId: 1, type: 'file', path: 'ops/k8s.md', name: 'k8s.md', status: 'completed', chunkCount: 1, createdAt: 1, updatedAt: 1 },
    ]);
    const grep = await callTool(entry, {
      action: 'call',
      tool: 'knowledge_grep',
      arguments: { base: '1', pattern: 'docker' },
    });
    expect((grep.results as Array<{ itemId: string }>).map((r) => r.itemId)).toEqual(['i1']);
    const badRegex = await callTool(entry, {
      action: 'call',
      tool: 'knowledge_grep',
      arguments: { base: '1', pattern: '([a-z', isRegex: true },
    });
    expect(String(badRegex.error)).toContain('无效的正则表达式');
    const tree = await callTool(entry, {
      action: 'call',
      tool: 'knowledge_tree',
      arguments: { base: '部署规范' },
    });
    expect(tree.totalItems).toBe(2);
    expect(JSON.stringify(tree.tree)).toContain('docker.md');
  });

  it('knowledge_read 使用搜索句柄读取并拒绝篡改/跨会话/范围外句柄', async () => {
    searchMock.mockResolvedValue([
      {
        chunkId: 'chunk-1', content: '正文', score: 0.9, scoreKind: 'relevance', rank: 1,
        itemName: 'docker.md', itemPath: 'ops/docker.md', knowledgeBaseName: '部署规范',
        baseId: 1, itemId: 'item-1',
      },
    ]);
    const searched = await callTool(entry, {
      action: 'call',
      tool: 'knowledge_search',
      arguments: { query: '端口', base: '1' },
    });
    const handle = (searched.results as Array<{ handle: string }>)[0]?.handle ?? '';
    getItemByIdMock.mockResolvedValue({
      id: 'item-1', baseId: 1, type: 'note', path: 'note_1.md', name: 'docker.md',
      status: 'completed', chunkCount: 2, createdAt: 1, updatedAt: 1,
    });
    getChunksByItemIdMock.mockResolvedValue([
      { id: 'c1', itemId: 'item-1', content: '第一段', tokenCount: 1, chunkIndex: 0, metadata: '{}' },
      { id: 'c2', itemId: 'item-1', content: '第二段', tokenCount: 1, chunkIndex: 1, metadata: '{}' },
    ]);
    const read = await callTool(entry, {
      action: 'call',
      tool: 'knowledge_read',
      arguments: { handle, page: 1 },
    });
    expect(read.itemId).toBe('item-1');
    expect(read.content).toContain('第一段');
    expect(read.hasNext).toBe(false);

    // info 改签名段中间字符，避免只改末位导致 base64url 尾位被忽略而仍解码为同一字节
    const signatureStart = handle.lastIndexOf('.') + 1;
    const tamperIndex = signatureStart + Math.floor((handle.length - signatureStart) / 2);
    const tampered =
      handle.slice(0, tamperIndex) +
      (handle[tamperIndex] === 'A' ? 'B' : 'A') +
      handle.slice(tamperIndex + 1);
    const badSignature = await callTool(entry, {
      action: 'call',
      tool: 'knowledge_read',
      arguments: { handle: tampered },
    });
    expect(String(badSignature.error)).toContain('REFERENCE_SIGNATURE_MISMATCH');

    // info 本轮挂载范围移除后拒绝读取
    resolveMountsMock.mockResolvedValue([]);
    const outside = await callTool(entry, {
      action: 'call',
      tool: 'knowledge_read',
      arguments: { handle },
    });
    expect(String(outside.error)).toContain('不在本轮可读取的挂载范围');
  });

  it('缺少会话上下文时 call 返回错误，list 仍可列出操作', async () => {
    const noContextEntry = createKnowledgeToolEntry({ getContext: () => undefined });
    const list = await callTool(noContextEntry, { action: 'list' });
    expect((list.operations as unknown[]).length).toBe(5);
    const call = await callTool(noContextEntry, {
      action: 'call',
      tool: 'knowledge_base_search',
      arguments: { query: '部署' },
    });
    expect(String(call.error)).toContain('缺少会话上下文');
  });

  it('工具自身声明只读 effect，供调度器识别可并行', () => {
    const entry = createKnowledgeToolEntry({ getContext: () => undefined });
    expect((entry.tool as unknown as { effect?: string }).effect).toBe('read');
  });
});
