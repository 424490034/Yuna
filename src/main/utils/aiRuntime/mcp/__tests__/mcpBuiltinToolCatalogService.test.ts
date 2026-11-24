// info 内置 MCP 工具目录服务测试
// info 覆盖：持久快照首轮命中、失效后不回填、收敛移除与清空

import {
  computeToolsCacheHash,
  serializeToolsCachePayload,
} from '../toolDefsCacheCore';
import type { McpServerConfig, McpTool } from '../types';

// info 持久缓存读取 mock
const mockGetToolsCacheRaw = jest.fn();
// info 配置读取 mock
const mockGetById = jest.fn();

jest.mock('../../../logger', () => ({
  aiLogger: {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
  },
}));

jest.mock('../../../nodeServer/store/ai/mcp', () => ({
  McpServerStore: {
    getToolsCacheRaw: (...args: unknown[]) => mockGetToolsCacheRaw(...args),
    getById: (...args: unknown[]) => mockGetById(...args),
  },
}));

// info 构造内置 server 配置
function buildConfig(): McpServerConfig {
  return {
    id: 'builtin.a',
    name: 'a',
    transport: 'inMemory',
    autoStart: true,
    autoApproveTools: [],
    disabledTools: [],
    disabledAutoApproveTools: [],
    isTrusted: true,
    sortOrder: 0,
    isActive: true,
    shareWithOpenclaw: false,
    isBuiltin: true,
    builtinId: 'builtin.a',
    createdAt: 1,
    updatedAt: 1,
  };
}

// info 构造测试工具
function buildTool(name: string): McpTool {
  return {
    name,
    description: name,
    inputSchema: { type: 'object', properties: {} },
    serverId: 'builtin.a',
    serverName: 'a',
  };
}

// info 生成与配置匹配的持久缓存载荷
function buildPersistedPayload(config: McpServerConfig, tools: McpTool[]): string {
  const hash = computeToolsCacheHash({
    transport: config.transport,
    command: config.command,
    args: config.args,
    env: config.env,
    baseUrl: config.baseUrl,
    headers: config.headers,
    builtinId: config.builtinId,
  });
  const raw = serializeToolsCachePayload(tools, hash, Date.now());
  if (!raw) throw new Error('测试载荷生成失败');
  return raw;
}

describe('mcpBuiltinToolCatalogService', () => {
  beforeEach(() => {
    jest.resetModules();
    jest.clearAllMocks();
    mockGetById.mockReset();
    mockGetToolsCacheRaw.mockReset();
  });

  it('首轮可从持久缓存返回已知工具，无需连接', async () => {
    const config = buildConfig();
    mockGetById.mockResolvedValue(config);
    mockGetToolsCacheRaw.mockResolvedValue(
      buildPersistedPayload(config, [buildTool('one'), buildTool('two')]),
    );
    const { resolveBuiltinToolSnapshot } = await import(
      '../mcpBuiltinToolCatalogService'
    );

    const tools = await resolveBuiltinToolSnapshot(config.id);

    expect(tools.map((tool) => tool.name)).toEqual(['one', 'two']);
    expect(mockGetToolsCacheRaw).toHaveBeenCalledWith(config.id);
  });

  it('配置 hash 不匹配时持久缓存不复用', async () => {
    const config = buildConfig();
    const stale = buildPersistedPayload(config, [buildTool('one')]);
    mockGetToolsCacheRaw.mockResolvedValue(stale);
    const { resolveBuiltinToolSnapshot } = await import(
      '../mcpBuiltinToolCatalogService'
    );

    const tools = await resolveBuiltinToolSnapshot(config.id, {
      ...config,
      args: ['changed'],
    });

    expect(tools).toEqual([]);
  });

  it('失效后不再回填持久缓存', async () => {
    const config = buildConfig();
    mockGetToolsCacheRaw.mockResolvedValue(
      buildPersistedPayload(config, [buildTool('one')]),
    );
    const { invalidateBuiltinToolCatalog, resolveBuiltinToolSnapshot } = await import(
      '../mcpBuiltinToolCatalogService'
    );

    invalidateBuiltinToolCatalog(config.id);
    const tools = await resolveBuiltinToolSnapshot(config.id, config);

    expect(tools).toEqual([]);
    expect(mockGetToolsCacheRaw).not.toHaveBeenCalled();
  });

  it('成功连接记录的快照优先于持久缓存', async () => {
    const config = buildConfig();
    const { recordBuiltinToolSnapshot, resolveBuiltinToolSnapshot } = await import(
      '../mcpBuiltinToolCatalogService'
    );

    recordBuiltinToolSnapshot(config.id, [buildTool('fresh')]);
    const tools = await resolveBuiltinToolSnapshot(config.id, config);

    expect(tools.map((tool) => tool.name)).toEqual(['fresh']);
    expect(mockGetToolsCacheRaw).not.toHaveBeenCalled();
  });

  it('连接成功但工具为空时不回填旧持久缓存', async () => {
    const config = buildConfig();
    mockGetToolsCacheRaw.mockResolvedValue(
      buildPersistedPayload(config, [buildTool('stale')]),
    );
    const { recordBuiltinToolSnapshot, resolveBuiltinToolSnapshot } = await import(
      '../mcpBuiltinToolCatalogService'
    );

    recordBuiltinToolSnapshot(config.id, []);
    const tools = await resolveBuiltinToolSnapshot(config.id, config);

    expect(tools).toEqual([]);
    expect(mockGetToolsCacheRaw).not.toHaveBeenCalled();
  });

  it('按活跃集合收敛后移除已删除 server', async () => {
    const { getCachedBuiltinToolSnapshot, reconcileBuiltinToolCatalog, recordBuiltinToolSnapshot } =
      await import('../mcpBuiltinToolCatalogService');

    recordBuiltinToolSnapshot('builtin.a', [buildTool('one')]);
    recordBuiltinToolSnapshot('builtin.b', [buildTool('two')]);
    reconcileBuiltinToolCatalog(['builtin.b']);

    expect(getCachedBuiltinToolSnapshot('builtin.a')).toEqual([]);
    expect(getCachedBuiltinToolSnapshot('builtin.b')).toHaveLength(1);
  });

  it('清空后不保留快照与失效标记', async () => {
    const {
      clearBuiltinToolCatalog,
      getBuiltinToolCatalogSize,
      invalidateBuiltinToolCatalog,
      recordBuiltinToolSnapshot,
      resolveBuiltinToolSnapshot,
    } = await import('../mcpBuiltinToolCatalogService');

    recordBuiltinToolSnapshot('builtin.a', [buildTool('one')]);
    invalidateBuiltinToolCatalog('builtin.b');
    clearBuiltinToolCatalog();

    expect(getBuiltinToolCatalogSize()).toBe(0);
    expect(await resolveBuiltinToolSnapshot('builtin.b', buildConfig())).toEqual([]);
  });
});

export {};
