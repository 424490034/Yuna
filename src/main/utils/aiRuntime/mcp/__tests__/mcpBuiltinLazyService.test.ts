// info 内置 MCP 按需连接服务测试
// info 覆盖：启动不预连接、设置打开按启用项连接、并发首用单飞、失败重试、关闭清理

// info server 配置读取替身
const mockGetById = jest.fn();
const mockGetAll = jest.fn();
// info 运行时替身
const mockConnectBuiltin = jest.fn();
const mockDisconnect = jest.fn();
const mockGetRuntimeInfo = jest.fn();
const mockGetTools = jest.fn();
const mockSetOnToolListChanged = jest.fn();
// info 注册表替身
const mockGetOrCreate = jest.fn();
const mockHas = jest.fn();
const mockRemove = jest.fn();
const mockRecreate = jest.fn();
// info 工具注册替身
const mockRegisterMcpTools = jest.fn();
// info 启用判定替身
const mockIsBuiltinServerEnabled = jest.fn();

jest.mock('../../../nodeServer/store/ai/mcp', () => ({
  McpServerStore: {
    getById: (...args: unknown[]) => mockGetById(...args),
    getAll: (...args: unknown[]) => mockGetAll(...args),
  },
}));

jest.mock('../McpClientRuntime', () => ({
  McpClientRuntime: {
    connectBuiltin: (...args: unknown[]) => mockConnectBuiltin(...args),
    disconnect: (...args: unknown[]) => mockDisconnect(...args),
    getRuntimeInfo: (...args: unknown[]) => mockGetRuntimeInfo(...args),
    getTools: (...args: unknown[]) => mockGetTools(...args),
    setOnToolListChanged: (...args: unknown[]) => mockSetOnToolListChanged(...args),
  },
}));

jest.mock('../builtins/registry', () => ({
  BuiltinMcpRegistry: {
    getOrCreate: (...args: unknown[]) => mockGetOrCreate(...args),
    has: (...args: unknown[]) => mockHas(...args),
    remove: (...args: unknown[]) => mockRemove(...args),
    recreate: (...args: unknown[]) => mockRecreate(...args),
  },
}));

jest.mock('../McpToolAdapter', () => ({
  registerMcpTools: (...args: unknown[]) => mockRegisterMcpTools(...args),
  unregisterMcpTools: jest.fn(),
  syncMcpToolsToRegistry: jest.fn(),
}));

jest.mock('../builtins/builtinSettings', () => ({
  isBuiltinServerEnabled: (...args: unknown[]) => mockIsBuiltinServerEnabled(...args),
}));

jest.mock('../mcpStartupSettings', () => ({
  readMcpStartupTimeoutMsSetting: jest.fn(() => 1000),
}));

// info 内置 server 配置
const BUILTIN_A = {
  id: 'builtin.a',
  name: 'a',
  transport: 'inMemory',
  isBuiltin: true,
  builtinId: 'builtin.a',
  autoStart: true,
  isActive: true,
};

// info 未启用的按需内置 server 配置
const BUILTIN_B = {
  id: 'builtin.b',
  name: 'b',
  transport: 'inMemory',
  isBuiltin: true,
  builtinId: 'builtin.b',
  autoStart: false,
  isActive: true,
};

// info 外部用户 server 配置
const USER_SERVER = {
  id: 'user.one',
  name: 'one',
  transport: 'stdio',
  isBuiltin: false,
  autoStart: true,
  isActive: true,
};

describe('mcpBuiltinLazyService', () => {
  beforeEach(() => {
    jest.resetModules();
    jest.clearAllMocks();
    mockGetById.mockResolvedValue(BUILTIN_A);
    mockGetAll.mockResolvedValue([BUILTIN_A, BUILTIN_B, USER_SERVER]);
    mockGetOrCreate.mockResolvedValue({ connect: jest.fn() });
    mockHas.mockReturnValue(false);
    mockConnectBuiltin.mockResolvedValue({ serverId: 'builtin.a', status: 'connected' });
    mockGetRuntimeInfo.mockReturnValue({ serverId: 'builtin.a', status: 'connected' });
    mockGetTools.mockReturnValue([{ name: 'tool-a' }]);
    mockRegisterMcpTools.mockResolvedValue(['mcp__a__tool-a']);
    mockIsBuiltinServerEnabled.mockImplementation(
      (_builtinId: unknown, autoStart: unknown) => Boolean(autoStart),
    );
  });

  it('初始化只安装工具变更监听，不预创建或预连接内置 server', async () => {
    const { initMcpBuiltinLazyService } = await import('../mcpBuiltinLazyService');
    initMcpBuiltinLazyService();

    expect(mockSetOnToolListChanged).toHaveBeenCalledTimes(1);
    expect(mockGetOrCreate).not.toHaveBeenCalled();
    expect(mockConnectBuiltin).not.toHaveBeenCalled();
  });

  it('首次使用时创建实例、连接并注册工具', async () => {
    const { ensureBuiltinServerReady } = await import('../mcpBuiltinLazyService');
    const result = await ensureBuiltinServerReady('builtin.a');

    expect(result.state).toBe('ready');
    expect(result.toolCount).toBe(1);
    expect(mockGetOrCreate).toHaveBeenCalledWith('builtin.a');
    expect(mockConnectBuiltin).toHaveBeenCalledWith('builtin.a');
    expect(mockRegisterMcpTools).toHaveBeenCalledWith('builtin.a');
  });

  it('并发首用只创建并连接一次', async () => {
    const { ensureBuiltinServerReady } = await import('../mcpBuiltinLazyService');
    const [first, second] = await Promise.all([
      ensureBuiltinServerReady('builtin.a'),
      ensureBuiltinServerReady('builtin.a'),
    ]);

    expect(first.state).toBe('ready');
    expect(second.state).toBe('ready');
    expect(mockConnectBuiltin).toHaveBeenCalledTimes(1);
    expect(mockRegisterMcpTools).toHaveBeenCalledTimes(1);
  });

  it('打开设置时仅连接启用中的内置 server', async () => {
    const { ensureEnabledBuiltinServers } = await import('../mcpBuiltinLazyService');
    await ensureEnabledBuiltinServers({ windowMs: 500 });

    expect(mockGetOrCreate).toHaveBeenCalledTimes(1);
    expect(mockGetOrCreate).toHaveBeenCalledWith('builtin.a');
    expect(mockConnectBuiltin).not.toHaveBeenCalledWith('builtin.b');
    expect(mockConnectBuiltin).not.toHaveBeenCalledWith('user.one');
  });

  it('连接失败标记 failed，强制重试可恢复 ready', async () => {
    mockConnectBuiltin
      .mockResolvedValueOnce({ serverId: 'builtin.a', status: 'error', error: '工厂不可用' })
      .mockResolvedValueOnce({ serverId: 'builtin.a', status: 'connected' });
    const { ensureBuiltinServerReady, getBuiltinLazyStates } = await import(
      '../mcpBuiltinLazyService'
    );

    const failed = await ensureBuiltinServerReady('builtin.a');
    expect(failed.state).toBe('failed');
    expect(getBuiltinLazyStates()['builtin.a'].state).toBe('failed');

    const retried = await ensureBuiltinServerReady('builtin.a', { force: true });
    expect(retried.state).toBe('ready');
    expect(getBuiltinLazyStates()['builtin.a'].state).toBe('ready');
  });

  it('自然失败后可通过重建入口重试', async () => {
    mockConnectBuiltin
      .mockResolvedValueOnce({ serverId: 'builtin.a', status: 'error', error: '连接失败' })
      .mockResolvedValueOnce({ serverId: 'builtin.a', status: 'connected' });
    const { ensureBuiltinServerReady, retryBuiltinServerReady } = await import(
      '../mcpBuiltinLazyService'
    );

    const failed = await ensureBuiltinServerReady('builtin.a');
    expect(failed.state).toBe('failed');

    const retried = await retryBuiltinServerReady('builtin.a');
    expect(mockRecreate).toHaveBeenCalledWith('builtin.a');
    expect(retried.state).toBe('ready');
  });

  it('关闭时断开已连接实例并释放注册表条目', async () => {
    const { ensureBuiltinServerReady, shutdownBuiltinLazyService } = await import(
      '../mcpBuiltinLazyService'
    );
    await ensureBuiltinServerReady('builtin.a');

    await shutdownBuiltinLazyService();

    expect(mockDisconnect).toHaveBeenCalledWith('builtin.a');
    expect(mockRemove).toHaveBeenCalledWith('builtin.a');
    const { getBuiltinLazyStates } = await import('../mcpBuiltinLazyService');
    expect(getBuiltinLazyStates()['builtin.a']).toBeUndefined();
  });

  it('非内置 server 不进入按需连接', async () => {
    mockGetById.mockResolvedValue(USER_SERVER);
    const { ensureBuiltinServerReady } = await import('../mcpBuiltinLazyService');
    const result = await ensureBuiltinServerReady('user.one');

    expect(result.state).toBe('failed');
    expect(mockGetOrCreate).not.toHaveBeenCalled();
  });
});

export {};
