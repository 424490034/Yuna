// info MCP 工具发现接口就绪状态测试
// info 覆盖：内置 server 就绪超时/成功显式回传 readiness，外部 server 不参与等待

// info 依赖 mock
const mockEnsureToolsReady = jest.fn();
const mockListTools = jest.fn();

jest.mock('../McpService', () => ({
  listMcpTools: (...args: unknown[]) => mockListTools(...args),
}));

jest.mock('../mcpBuiltinLazyService', () => ({
  ensureBuiltinServerToolsReady: (...args: unknown[]) => mockEnsureToolsReady(...args),
  ensureEnabledBuiltinServers: jest.fn(),
  MCP_BUILTIN_DISCOVERY_TIMEOUT_MS: 5_000,
}));

jest.mock('../workspaceDiscovery', () => ({
  syncWorkspaceDiscoveredMcpServers: jest.fn(),
}));

jest.mock('../../../nodeServer/server/ideAsync/workspaceSnapshot', () => ({
  readIdeWorkspaceRoot: () => '',
}));

jest.mock('../builtins/builtinSettings', () => ({
  getBuiltinMcpSettings: jest.fn(),
  updateBuiltinMcpSettings: jest.fn(),
}));

jest.mock('../builtins/seed', () => ({
  BUILTIN_SEED: [],
}));

jest.mock('../../../logger', () => ({
  aiLogger: {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
  },
}));

describe('mcpListToolsHandler 就绪状态', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('内置 server 就绪超时显式回传 readiness', async () => {
    mockEnsureToolsReady.mockResolvedValue({ state: 'timeout' });
    mockListTools.mockResolvedValue([]);
    const { mcpListToolsHandler } = await import('../../../nodeServer/server/ai/mcp');

    const result = await mcpListToolsHandler({
      requestBody: { body: { serverId: 'builtin.a' } },
    });

    expect(mockEnsureToolsReady).toHaveBeenCalledWith('builtin.a', 5_000);
    expect(result).toEqual({ data: { tools: [], readiness: { state: 'timeout' } } });
  });

  it('内置 server 就绪时回传工具与 ready', async () => {
    mockEnsureToolsReady.mockResolvedValue({ state: 'ready', toolCount: 1 });
    mockListTools.mockResolvedValue([{ name: 'echo' }]);
    const { mcpListToolsHandler } = await import('../../../nodeServer/server/ai/mcp');

    const result = await mcpListToolsHandler({
      requestBody: { body: { serverId: 'builtin.a' } },
    });

    expect(result).toEqual({
      data: { tools: [{ name: 'echo' }], readiness: { state: 'ready', toolCount: 1 } },
    });
  });

  it('外部 server 标记 not-builtin 且直接读缓存', async () => {
    mockEnsureToolsReady.mockResolvedValue({ state: 'not-builtin' });
    mockListTools.mockResolvedValue([{ name: 'remote' }]);
    const { mcpListToolsHandler } = await import('../../../nodeServer/server/ai/mcp');

    const result = await mcpListToolsHandler({
      requestBody: { body: { serverId: 'user.one' } },
    });

    expect(result).toEqual({
      data: { tools: [{ name: 'remote' }], readiness: { state: 'not-builtin' } },
    });
  });
});

export {};
