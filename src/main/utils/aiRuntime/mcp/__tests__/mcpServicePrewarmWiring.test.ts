// info MCP 服务生命周期预热接线测试
// info 覆盖：配置就绪后安排空闲预热、配置变更取消预热并失效快照

// info server 配置读取替身
const mockGetById = jest.fn();
const mockGetAll = jest.fn();
// info 运行时替身
const mockConnectBuiltin = jest.fn();
const mockDisconnect = jest.fn();
const mockGetRuntimeInfo = jest.fn();
const mockGetTools = jest.fn();
// info 注册表替身
const mockGetOrCreate = jest.fn();
const mockRemoveEntry = jest.fn();
// info 工具注册替身
const mockRegisterMcpTools = jest.fn();
const mockUnregisterMcpTools = jest.fn();
// info 生命周期预热替身
const mockSchedulePrewarm = jest.fn();
const mockCancelPrewarm = jest.fn();
// info 工具快照失效替身
const mockInvalidateCatalog = jest.fn();

jest.mock('../../../nodeServer/store/ai/mcp', () => ({
  McpServerStore: {
    getById: (...args: unknown[]) => mockGetById(...args),
    getAll: (...args: unknown[]) => mockGetAll(...args),
  },
}));

jest.mock('../McpClientRuntime', () => ({
  McpClientRuntime: {
    connectBuiltin: (...args: unknown[]) => mockConnectBuiltin(...args),
    connect: jest.fn(),
    disconnect: (...args: unknown[]) => mockDisconnect(...args),
    getRuntimeInfo: (...args: unknown[]) => mockGetRuntimeInfo(...args),
    getTools: (...args: unknown[]) => mockGetTools(...args),
    getAllRuntimeInfos: jest.fn(() => ({})),
    removeRuntimeEntry: jest.fn(),
    reconcileMountedServers: jest.fn(() => []),
    resetStormGuard: jest.fn(),
    setOnToolListChanged: jest.fn(),
    warmToolsCache: jest.fn(),
    prewarmBatch: jest.fn(),
    shutdown: jest.fn(),
  },
}));

jest.mock('../McpToolAdapter', () => ({
  registerMcpTools: (...args: unknown[]) => mockRegisterMcpTools(...args),
  unregisterMcpTools: (...args: unknown[]) => mockUnregisterMcpTools(...args),
  syncMcpToolsToRegistry: jest.fn(),
}));

jest.mock('../transport/index', () => ({
  refreshShellEnv: jest.fn(() => Promise.resolve()),
}));

jest.mock('../builtins/registry', () => ({
  BuiltinMcpRegistry: {
    getOrCreate: (...args: unknown[]) => mockGetOrCreate(...args),
    remove: (...args: unknown[]) => mockRemoveEntry(...args),
    has: jest.fn(),
    recreate: jest.fn(),
  },
}));

jest.mock('../builtins/builtinSettings', () => ({
  setOnDemandBuiltinEnabled: jest.fn(),
  isOnDemandBuiltinEnabled: jest.fn(() => false),
  isBuiltinServerEnabled: jest.fn(),
}));

jest.mock('../mcpAuthGovernanceCore', () => ({
  runMcpReauthorize: jest.fn(),
  runMcpUnauthorize: jest.fn(),
}));

jest.mock('../mcpStartupSettings', () => ({
  readMcpStartupTimeoutMsSetting: jest.fn(() => 250),
}));

jest.mock('../mcpBuiltinLazyService', () => ({
  cancelBuiltinPrewarm: (...args: unknown[]) => mockCancelPrewarm(...args),
  ensureEnabledBuiltinServers: jest.fn(),
  getBuiltinLazyStates: jest.fn(() => ({})),
  initMcpBuiltinLazyService: jest.fn(),
  markBuiltinServerFailed: jest.fn(),
  markBuiltinServerReady: jest.fn(),
  resetBuiltinLazyState: jest.fn(),
  retryBuiltinServerReady: jest.fn(),
  scheduleBuiltinPrewarm: (...args: unknown[]) => mockSchedulePrewarm(...args),
  shutdownBuiltinLazyService: jest.fn(),
}));

jest.mock('../mcpBuiltinToolCatalogService', () => ({
  invalidateBuiltinToolCatalog: (...args: unknown[]) => mockInvalidateCatalog(...args),
}));

describe('MCP 服务生命周期预热接线', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockGetAll.mockResolvedValue([]);
    mockGetRuntimeInfo.mockReturnValue({ serverId: 'builtin.github', status: 'disconnected' });
  });

  it('初始化在配置读取完成后安排空闲预热', async () => {
    const { initMcpService, shutdownMcpService } = await import('../McpService');

    await initMcpService();

    expect(mockGetAll).toHaveBeenCalled();
    expect(mockSchedulePrewarm).toHaveBeenCalledTimes(1);
    await shutdownMcpService();
  });

  it('配置变更取消预热并失效该 server 快照', async () => {
    mockGetById.mockResolvedValue({
      id: 'builtin.github',
      name: 'github',
      transport: 'inMemory',
      isBuiltin: true,
      builtinId: 'builtin.github',
      autoStart: false,
      isActive: true,
    });
    const { setBuiltinServerEnabled } = await import('../McpService');

    await setBuiltinServerEnabled('builtin.github', false);

    expect(mockCancelPrewarm).toHaveBeenCalledTimes(1);
    expect(mockInvalidateCatalog).toHaveBeenCalledWith('builtin.github');
  });
});

export {};
