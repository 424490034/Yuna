/**
 * @jest-environment node
 */
// info 网关 MCP / 知识库路由集成测试：鉴权、来源守卫、列表/详情/检索、JSON-RPC 代理

// info Elysia Node 适配器在 Jest 下会拉入 ESM-only 依赖（crossws），路由断言只走 app.handle，无需真实监听器
jest.mock('@elysia/node', () => ({
  node: () => (app: unknown) => app,
}));

// info 网关 key 桩（避免加载 electron-store）
jest.mock('../../apiKeyStore', () => ({
  ensureGatewayApiKey: () => 'sk-test-gateway',
}));

// info ApiKeyManager 哈希 key 桩（认证中间件的第二来源）
jest.mock('../../../../nodeServer/server/gateway/ApiKeyManager', () => ({
  apiKeyManager: { verify: () => ({ valid: false }) },
}));

// info MCP 运行时桩
const mockGetMcpList = jest.fn();
const mockListMcpTools = jest.fn();
const mockGetMcpRuntimeInfo = jest.fn();
const mockCallTool = jest.fn();
jest.mock('../../../mcp/McpService', () => ({
  getMcpList: () => mockGetMcpList(),
  listMcpTools: (serverId: string) => mockListMcpTools(serverId),
  getMcpRuntimeInfo: (serverId: string) => mockGetMcpRuntimeInfo(serverId),
}));
jest.mock('../../../mcp/McpClientRuntime', () => ({
  McpClientRuntime: { callTool: (...args: unknown[]) => mockCallTool(...args) },
}));

// info 知识库存储与检索桩
const mockGetKnowledgeList = jest.fn();
const mockGetKnowledgeDetail = jest.fn();
const mockGetIndexedBases = jest.fn();
const mockSearch = jest.fn();
const mockGenerateEmbedding = jest.fn();
jest.mock('../../../../nodeServer/store/ai/knowledge', () => ({
  AIKnowledgeStore: {
    getKnowledgeList: () => mockGetKnowledgeList(),
    getKnowledgeDetail: (id: number) => mockGetKnowledgeDetail(id),
  },
}));
jest.mock('../../../../ai/tools/repository/KnowledgeSearchService', () => ({
  KnowledgeSearchService: {
    getIndexedKnowledgeBases: () => mockGetIndexedBases(),
    search: (params: unknown) => mockSearch(params),
  },
}));
jest.mock('../../../../ai/tools/repository/EmbeddingService', () => ({
  EmbeddingService: { generateEmbedding: (...args: unknown[]) => mockGenerateEmbedding(...args) },
}));
jest.mock('../../../../logger', () => ({
  aiLogger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() },
}));

// info 知识库索引快照桩（避免测试拉起 better-sqlite3）
jest.mock('../../../core/KnowledgeSnapshotReader', () => ({
  KnowledgeSnapshotReader: { readSnapshot: jest.fn() },
}));

import { bearer } from '@elysia/bearer';
import { Elysia } from 'elysia';

import { authorizeApiRequest } from '../../middleware/auth';
import { screenRequestSource } from '../../middleware/sourceGuard';
import { KnowledgeSnapshotReader } from '../../../core/KnowledgeSnapshotReader';
import { knowledgeRoutes } from '../knowledge';
import { mcpRoutes } from '../mcp';

// info 测试用网关组合：与 app.ts 相同的来源守卫 + v1 鉴权守卫 + 新增路由，
// info 只剔除依赖整条 AI 运行时的既有路由，保证断言聚焦本次新增能力
function buildTestApp() {
  const v1 = new Elysia({ prefix: '/v1' })
    .use(bearer())
    .guard({
      as: 'scoped',
      beforeHandle: ({ bearer: token, headers, set, request }) => {
        const googleApiKey =
          headers['x-goog-api-key'] ?? new URL(request.url).searchParams.get('key') ?? undefined;
        const failure = authorizeApiRequest(headers['x-api-key'], token, googleApiKey);
        if (!failure) return undefined;
        set.status = failure.status;
        return { error: { message: failure.error } };
      },
    })
    .use(mcpRoutes)
    .use(knowledgeRoutes);

  return new Elysia()
    .onRequest(({ request, set }) => {
      const rejection = screenRequestSource(request);
      if (!rejection) return undefined;
      set.status = 403;
      return { error: { message: rejection } };
    })
    .use(v1);
}

// info 构造已鉴权的回环请求
function makeRequest(path: string, init: RequestInit & { host?: string; peer?: string } = {}): Request {
  const { host = 'localhost:23333', peer = '127.0.0.1', ...rest } = init;
  const request = new Request(`http://localhost:23333${path}`, {
    ...rest,
    headers: {
      'x-api-key': 'sk-test-gateway',
      host,
      ...(rest.headers as Record<string, string> | undefined),
    },
  });
  Object.defineProperty(request, 'ip', { value: peer, configurable: true });
  return request;
}

// info 发送 JSON 请求
function postJson(path: string, body: unknown, extra: { host?: string; peer?: string } = {}): Request {
  return makeRequest(path, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
    ...extra,
  });
}

// info 基础 MCP server 桩数据
function seedMcp(): void {
  mockGetMcpList.mockResolvedValue({
    servers: [{ id: 'server-1', name: 'Echo Server' }],
    runtimes: { 'server-1': { serverId: 'server-1', status: 'connected', toolCount: 1 } },
  });
  mockListMcpTools.mockResolvedValue([
    { name: 'echo', description: '回显', inputSchema: { type: 'object' }, serverId: 'server-1', serverName: 'Echo Server' },
  ]);
  mockGetMcpRuntimeInfo.mockReturnValue({ serverId: 'server-1', status: 'connected', toolCount: 1 });
  mockCallTool.mockResolvedValue({ content: [{ type: 'text', text: 'ok' }] });
}

// info 基础知识库桩数据
function seedKnowledge(): void {
  const base = {
    id: 1,
    name: 'Docs',
    description: '文档库',
    rootPath: '/docs',
    status: 'ready',
    searchMode: 'keyword',
    documentCount: 3,
  };
  mockGetKnowledgeList.mockResolvedValue({ list: [base] });
  mockGetKnowledgeDetail.mockResolvedValue(base);
  mockGetIndexedBases.mockResolvedValue([base]);
  // info 索引快照默认返回成功数据
  (KnowledgeSnapshotReader.readSnapshot as jest.Mock).mockResolvedValue({
    success: true,
    data: {
      config: { totalDocs: 3, dimension: 1536, metric: 'cosine', docCount: 3 },
      indexMetadata: {
        version: 1,
        totalChunks: 12,
        indexedChunks: 12,
        failedChunks: 0,
        status: 'healthy',
      },
      chunkCount: 12,
      readAt: 1_700_000_000_000,
    },
  });
  mockSearch.mockResolvedValue([
    {
      chunkId: 'c1',
      content: '部署步骤',
      score: 0.8,
      rank: 1,
      itemName: 'guide.md',
      itemPath: '/docs/guide.md',
      knowledgeBaseName: 'Docs',
      baseId: 1,
      itemId: 'i1',
    },
  ]);
}

describe('网关 MCP / 知识库路由', () => {
  const app = buildTestApp();

  beforeEach(() => {
    jest.clearAllMocks();
    seedMcp();
    seedKnowledge();
  });

  it('缺凭据返回 401（新增路由同样受 v1 守卫保护）', async () => {
    const request = new Request('http://localhost:23333/v1/mcps');
    Object.defineProperty(request, 'ip', { value: '127.0.0.1', configurable: true });
    const response = await app.handle(request);
    expect(response.status).toBe(401);
  });

  it('非回环来源返回 403', async () => {
    const response = await app.handle(makeRequest('/v1/mcps', { peer: '192.168.1.10' }));
    expect(response.status).toBe(403);
  });

  it('非回环 Host 返回 403（DNS rebinding）', async () => {
    const response = await app.handle(makeRequest('/v1/mcps', { host: 'evil.example.com' }));
    expect(response.status).toBe(403);
  });

  it('GET /v1/mcps 返回服务器列表与代理地址', async () => {
    const response = await app.handle(makeRequest('/v1/mcps'));
    expect(response.status).toBe(200);
    const payload = (await response.json()) as {
      servers: Array<{ id: string; name: string; url: string; status: string }>;
    };
    expect(payload.servers).toEqual([
      {
        id: 'server-1',
        name: 'Echo Server',
        url: 'http://localhost:23333/v1/mcps/server-1/mcp',
        status: 'connected',
      },
    ]);
  });

  it('GET /v1/mcps/:id 返回详情与工具清单', async () => {
    const response = await app.handle(makeRequest('/v1/mcps/server-1'));
    expect(response.status).toBe(200);
    const payload = (await response.json()) as { tools: Array<{ name: string }> };
    expect(payload.tools.map((tool) => tool.name)).toEqual(['echo']);
  });

  it('GET /v1/mcps/:id 未知服务器返回 404', async () => {
    const response = await app.handle(makeRequest('/v1/mcps/nope'));
    expect(response.status).toBe(404);
  });

  it('POST /v1/mcps/:id/mcp 处理 initialize', async () => {
    const response = await app.handle(
      postJson('/v1/mcps/server-1/mcp', { jsonrpc: '2.0', id: 1, method: 'initialize', params: {} }),
    );
    expect(response.status).toBe(200);
    const payload = (await response.json()) as { result: { serverInfo: { name: string } } };
    expect(payload.result.serverInfo.name).toBe('yuna-gateway');
  });

  it('POST /v1/mcps/:id/mcp 处理 tools/call', async () => {
    const response = await app.handle(
      postJson('/v1/mcps/server-1/mcp', {
        jsonrpc: '2.0',
        id: 2,
        method: 'tools/call',
        params: { name: 'echo', arguments: { text: 'hi' } },
      }),
    );
    expect(response.status).toBe(200);
    expect(mockCallTool).toHaveBeenCalledWith('server-1', 'echo', { text: 'hi' });
    const payload = (await response.json()) as { result: { content: Array<{ text: string }> } };
    expect(payload.result.content[0]?.text).toBe('ok');
  });

  it('POST /v1/mcps/:id/mcp 通知返回 202', async () => {
    const response = await app.handle(
      postJson('/v1/mcps/server-1/mcp', { jsonrpc: '2.0', method: 'notifications/initialized' }),
    );
    expect(response.status).toBe(202);
  });

  it('GET /v1/knowledge-bases 返回摘要列表', async () => {
    const response = await app.handle(makeRequest('/v1/knowledge-bases'));
    expect(response.status).toBe(200);
    const payload = (await response.json()) as { knowledgeBases: Array<{ id: number; name: string }> };
    expect(payload.knowledgeBases).toEqual([
      {
        id: 1,
        name: 'Docs',
        description: '文档库',
        rootPath: '/docs',
        status: 'ready',
        searchMode: 'keyword',
        documentCount: 3,
      },
    ]);
  });

  it('GET /v1/knowledge-bases/:id 未知 id 返回 404', async () => {
    mockGetKnowledgeDetail.mockResolvedValue(null);
    const response = await app.handle(makeRequest('/v1/knowledge-bases/9'));
    expect(response.status).toBe(404);
  });

  // info 详情返回索引快照（配置 + 索引元数据）
  it('GET /v1/knowledge-bases/:id 返回索引快照', async () => {
    const response = await app.handle(makeRequest('/v1/knowledge-bases/1'));
    expect(response.status).toBe(200);
    const payload = (await response.json()) as {
      id: number;
      indexSnapshot: { chunkCount: number; indexMetadata: { status: string } } | null;
    };
    expect(payload.id).toBe(1);
    expect(payload.indexSnapshot?.chunkCount).toBe(12);
    expect(payload.indexSnapshot?.indexMetadata.status).toBe('healthy');
  });

  it('POST /v1/knowledge-bases/search 跨库检索并排序', async () => {
    const response = await app.handle(
      postJson('/v1/knowledge-bases/search', { query: '部署', topK: 3 }),
    );
    expect(response.status).toBe(200);
    const payload = (await response.json()) as { query: string; results: Array<{ chunkId: string }> };
    expect(payload.query).toBe('部署');
    expect(payload.results.map((item) => item.chunkId)).toEqual(['c1']);
    expect(mockSearch).toHaveBeenCalledWith(
      expect.objectContaining({ query: '部署', knowledgeBaseId: 1, topK: 6 }),
    );
  });

  it('POST /v1/knowledge-bases/search 缺 query 返回 400', async () => {
    const response = await app.handle(postJson('/v1/knowledge-bases/search', { topK: 3 }));
    expect(response.status).toBe(400);
  });

  it('POST /v1/knowledge-bases/search 指定知识库不存在时返回空结果', async () => {
    mockGetKnowledgeDetail.mockResolvedValue(null);
    const response = await app.handle(
      postJson('/v1/knowledge-bases/search', { query: '部署', knowledgeBaseId: 9 }),
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ query: '部署', results: [] });
  });
});
