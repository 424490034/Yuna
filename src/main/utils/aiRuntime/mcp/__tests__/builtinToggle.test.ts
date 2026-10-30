// info 按需内置 server 启停服务测试
// info 覆盖：启用走 getOrCreate + connectBuiltin + 注册工具；停用注销/断开/释放实例；非内置拒绝

// info server 配置读取替身
const mockGetById = jest.fn();
// info 运行时替身
const mockConnectBuiltin = jest.fn();
const mockDisconnect = jest.fn();
const mockGetRuntimeInfo = jest.fn();
const mockGetTools = jest.fn();
// info 工具注册替身
const mockRegisterMcpTools = jest.fn();
const mockUnregisterMcpTools = jest.fn();
// info 注册表替身
const mockGetOrCreate = jest.fn();
const mockRemoveEntry = jest.fn();
// info 按需启用标记写入替身
const mockSetOnDemandEnabled = jest.fn();

jest.mock('../../../nodeServer/store/ai/mcp', () => ({
  McpServerStore: {
    getById: (...args: unknown[]) => mockGetById(...args),
    getAll: jest.fn(() => Promise.resolve([])),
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
  isOnDemandBuiltinEnabled: jest.fn(() => false),
  setOnDemandBuiltinEnabled: (...args: unknown[]) => mockSetOnDemandEnabled(...args),
  isBuiltinServerEnabled: jest.fn(),
}));

// info 内置 server 配置
const GITHUB_CONFIG = {
  id: 'builtin.github',
  name: 'github',
  transport: 'inMemory',
  isBuiltin: true,
  builtinId: 'builtin.github',
  autoStart: false,
  isActive: true,
};

describe('setBuiltinServerEnabled', () => {
  beforeEach(() => {
    jest.resetModules();
    jest.clearAllMocks();
    mockGetById.mockResolvedValue(GITHUB_CONFIG);
    mockGetOrCreate.mockResolvedValue({});
    mockConnectBuiltin.mockResolvedValue({
      serverId: 'builtin.github',
      status: 'connected',
    });
    mockGetTools.mockReturnValue([{ name: 'gh_pr_view' }, { name: 'gh_pr_diff' }]);
    mockGetRuntimeInfo.mockReturnValue({
      serverId: 'builtin.github',
      status: 'disconnected',
    });
  });

  it('启用：写入启用标记并按需创建后连接注册工具', async () => {
    const { setBuiltinServerEnabled } = await import('../McpService');
    const result = await setBuiltinServerEnabled('builtin.github', true);

    expect(mockSetOnDemandEnabled).toHaveBeenCalledWith('builtin.github', true);
    expect(mockGetOrCreate).toHaveBeenCalledWith('builtin.github');
    expect(mockConnectBuiltin).toHaveBeenCalledWith('builtin.github');
    expect(mockRegisterMcpTools).toHaveBeenCalledWith('builtin.github');
    expect(result.status).toBe('connected');
    expect(result.toolCount).toBe(2);
  });

  it('停用：注销工具、断开运行时并释放注册表实例', async () => {
    const { setBuiltinServerEnabled } = await import('../McpService');
    const result = await setBuiltinServerEnabled('builtin.github', false);

    expect(mockSetOnDemandEnabled).toHaveBeenCalledWith('builtin.github', false);
    expect(mockUnregisterMcpTools).toHaveBeenCalledWith('builtin.github');
    expect(mockDisconnect).toHaveBeenCalledWith('builtin.github');
    expect(mockRemoveEntry).toHaveBeenCalledWith('builtin.github');
    expect(result.status).toBe('disconnected');
  });

  it('非内置 server 拒绝按需启停', async () => {
    mockGetById.mockResolvedValue({ ...GITHUB_CONFIG, isBuiltin: false, builtinId: undefined });
    const { setBuiltinServerEnabled } = await import('../McpService');
    await expect(setBuiltinServerEnabled('custom', true)).rejects.toThrow('仅内置 server');
  });
});
