// info 内置 MCP 按需连接服务测试
// info 覆盖：启动不预连接、设置打开按启用项连接、并发首用单飞、失败重试、关闭清理

// info server 配置读取替身
const mockGetById = jest.fn();
const mockGetAll = jest.fn();
// info 持久工具缓存读取替身
const mockGetToolsCacheRaw = jest.fn();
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
// info 全量工具同步替身
const mockSyncMcpToolsToRegistry = jest.fn();
// info 启用判定替身
const mockIsBuiltinServerEnabled = jest.fn();

jest.mock('../../../nodeServer/store/ai/mcp', () => ({
  McpServerStore: {
    getById: (...args: unknown[]) => mockGetById(...args),
    getAll: (...args: unknown[]) => mockGetAll(...args),
    getToolsCacheRaw: (...args: unknown[]) => mockGetToolsCacheRaw(...args),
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
  syncMcpToolsToRegistry: (...args: unknown[]) => mockSyncMcpToolsToRegistry(...args),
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
    mockGetToolsCacheRaw.mockResolvedValue(null);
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

  it('同一窗口内多个工具列表变更只触发一次全量 reconcile', async () => {
    jest.useFakeTimers();
    try {
      const { initMcpBuiltinLazyService } = await import('../mcpBuiltinLazyService');
      initMcpBuiltinLazyService();
      const onChange = mockSetOnToolListChanged.mock.calls[0][0] as (serverId: string) => void;
      onChange('builtin.a');
      onChange('builtin.b');
      onChange('builtin.a');
      expect(mockSyncMcpToolsToRegistry).not.toHaveBeenCalled();
      await jest.advanceTimersByTimeAsync(60);
      expect(mockSyncMcpToolsToRegistry).toHaveBeenCalledTimes(1);
    } finally {
      jest.useRealTimers();
    }
  });

  it('同步进行中到来的变更在收尾后合并补跑一次', async () => {
    jest.useFakeTimers();
    try {
      let release: () => void = () => undefined;
      mockSyncMcpToolsToRegistry.mockImplementationOnce(
        () =>
          new Promise<void>((resolve) => {
            release = resolve;
          }),
      );
      const { initMcpBuiltinLazyService } = await import('../mcpBuiltinLazyService');
      initMcpBuiltinLazyService();
      const onChange = mockSetOnToolListChanged.mock.calls[0][0] as (serverId: string) => void;
      onChange('builtin.a');
      await jest.advanceTimersByTimeAsync(60);
      expect(mockSyncMcpToolsToRegistry).toHaveBeenCalledTimes(1);
      // info 进行中连续上报只记一次待同步，不叠加多次全量同步
      onChange('builtin.b');
      onChange('builtin.a');
      release();
      await jest.advanceTimersByTimeAsync(0);
      await jest.advanceTimersByTimeAsync(60);
      expect(mockSyncMcpToolsToRegistry).toHaveBeenCalledTimes(2);
    } finally {
      jest.useRealTimers();
    }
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
    const summary = await ensureEnabledBuiltinServers({ windowMs: 500 });

    expect(mockGetOrCreate).toHaveBeenCalledTimes(1);
    expect(mockGetOrCreate).toHaveBeenCalledWith('builtin.a');
    expect(mockConnectBuiltin).not.toHaveBeenCalledWith('builtin.b');
    expect(mockConnectBuiltin).not.toHaveBeenCalledWith('user.one');
    expect(summary.total).toBe(1);
    expect(summary.ready).toEqual(['builtin.a']);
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

  it('有界等待超时显式返回 timeout 且并发复用同一连接', async () => {
    const deferred: { resolve?: (value: { serverId: string; status: string }) => void } = {};
    mockConnectBuiltin.mockReturnValue(
      new Promise<{ serverId: string; status: string }>((resolve) => {
        deferred.resolve = resolve;
      }),
    );
    const { ensureBuiltinServerReadyWithin } = await import('../mcpBuiltinLazyService');

    const timedOut = await ensureBuiltinServerReadyWithin('builtin.a', 10);
    expect(timedOut.state).toBe('timeout');
    expect(mockConnectBuiltin).toHaveBeenCalledTimes(1);

    const first = ensureBuiltinServerReadyWithin('builtin.a', 1_000);
    const second = ensureBuiltinServerReadyWithin('builtin.a', 1_000);
    expect(mockConnectBuiltin).toHaveBeenCalledTimes(1);
    deferred.resolve?.({ serverId: 'builtin.a', status: 'connected' });
    const [firstResult, secondResult] = await Promise.all([first, second]);
    expect(firstResult.state).toBe('ready');
    expect(secondResult.state).toBe('ready');
    expect(mockConnectBuiltin).toHaveBeenCalledTimes(1);
    expect(mockRegisterMcpTools).toHaveBeenCalledTimes(1);
  });

  it('失败冷却期内不重复发起连接', async () => {
    mockConnectBuiltin.mockResolvedValue({
      serverId: 'builtin.a',
      status: 'error',
      error: '连接失败',
    });
    const { ensureBuiltinServerReadyWithin } = await import('../mcpBuiltinLazyService');

    const first = await ensureBuiltinServerReadyWithin('builtin.a', 1_000);
    expect(first.state).toBe('failed');
    expect(first.error).toBe('连接失败');

    const second = await ensureBuiltinServerReadyWithin('builtin.a', 1_000);
    expect(second.state).toBe('failed');
    expect(mockConnectBuiltin).toHaveBeenCalledTimes(1);
  });

  it('工具发现入口对外部 server 返回 not-builtin', async () => {
    mockGetById.mockResolvedValue(USER_SERVER);
    const { ensureBuiltinServerToolsReady } = await import('../mcpBuiltinLazyService');

    const readiness = await ensureBuiltinServerToolsReady('user.one');
    expect(readiness.state).toBe('not-builtin');
    expect(mockConnectBuiltin).not.toHaveBeenCalled();
  });

  it('工具发现入口对内置 server 有界等待并返回就绪', async () => {
    const { ensureBuiltinServerToolsReady } = await import('../mcpBuiltinLazyService');

    const readiness = await ensureBuiltinServerToolsReady('builtin.a', 1_000);
    expect(readiness.state).toBe('ready');
    expect(readiness.toolCount).toBe(1);
    expect(mockConnectBuiltin).toHaveBeenCalledTimes(1);
  });

  it('工具发现窗口超时显式返回 timedOut，不静默缺工具', async () => {
    const BUILTIN_C = {
      id: 'builtin.c',
      name: 'c',
      transport: 'inMemory',
      isBuiltin: true,
      builtinId: 'builtin.c',
      autoStart: true,
      isActive: true,
    };
    const deferred: { resolve?: (value: { serverId: string; status: string }) => void } = {};
    mockGetAll.mockResolvedValue([BUILTIN_A, BUILTIN_C]);
    mockGetById.mockImplementation((serverId: unknown) =>
      Promise.resolve(serverId === 'builtin.c' ? BUILTIN_C : BUILTIN_A),
    );
    mockConnectBuiltin.mockImplementation((serverId: unknown) =>
      serverId === 'builtin.c'
        ? new Promise<{ serverId: string; status: string }>((resolve) => {
            deferred.resolve = resolve;
          })
        : Promise.resolve({ serverId: 'builtin.a', status: 'connected' }),
    );
    const { ensureEnabledBuiltinServers } = await import('../mcpBuiltinLazyService');

    const summary = await ensureEnabledBuiltinServers({ windowMs: 30 });
    expect(summary.total).toBe(2);
    expect(summary.ready).toEqual(['builtin.a']);
    expect(summary.timedOut).toEqual(['builtin.c']);
    expect(summary.failed).toEqual([]);

    deferred.resolve?.({ serverId: 'builtin.c', status: 'connected' });
    await Promise.resolve();
  });

  it('首轮列表派发与显式调用并发单飞，只连接一次', async () => {
    const deferred: { resolve?: (value: { serverId: string; status: string }) => void } = {};
    mockConnectBuiltin.mockReturnValue(
      new Promise<{ serverId: string; status: string }>((resolve) => {
        deferred.resolve = resolve;
      }),
    );
    const { ensureEnabledBuiltinServers, ensureBuiltinServerReadyWithin } = await import(
      '../mcpBuiltinLazyService'
    );

    const listTask = ensureEnabledBuiltinServers({ wait: false });
    const callTask = ensureBuiltinServerReadyWithin('builtin.a', 1_000);
    const summary = await listTask;

    expect(summary.timedOut).toEqual(['builtin.a']);
    deferred.resolve?.({ serverId: 'builtin.a', status: 'connected' });
    const callResult = await callTask;

    expect(callResult.state).toBe('ready');
    expect(mockConnectBuiltin).toHaveBeenCalledTimes(1);
    expect(mockRegisterMcpTools).toHaveBeenCalledTimes(1);
  });

  it('连接失败后失效已知工具快照，不再从持久缓存回填', async () => {
    const { ensureBuiltinServerReady, retryBuiltinServerReady } = await import(
      '../mcpBuiltinLazyService'
    );
    const { resolveBuiltinToolSnapshot } = await import(
      '../mcpBuiltinToolCatalogService'
    );

    await ensureBuiltinServerReady('builtin.a');
    expect(await resolveBuiltinToolSnapshot('builtin.a')).toHaveLength(1);

    mockConnectBuiltin.mockResolvedValue({
      serverId: 'builtin.a',
      status: 'error',
      error: '连接失败',
    });
    mockGetRuntimeInfo.mockReturnValue({ serverId: 'builtin.a', status: 'connected' });
    mockHas.mockReturnValue(true);
    const retried = await retryBuiltinServerReady('builtin.a');

    expect(retried.state).toBe('failed');
    expect(await resolveBuiltinToolSnapshot('builtin.a')).toEqual([]);
    expect(mockGetToolsCacheRaw).not.toHaveBeenCalled();
  });

  it('配置移除后收敛已知工具快照', async () => {
    const { ensureBuiltinServerReady, ensureEnabledBuiltinServers } = await import(
      '../mcpBuiltinLazyService'
    );
    const { getCachedBuiltinToolSnapshot } = await import(
      '../mcpBuiltinToolCatalogService'
    );

    await ensureBuiltinServerReady('builtin.a');
    expect(getCachedBuiltinToolSnapshot('builtin.a')).toHaveLength(1);

    mockGetAll.mockResolvedValue([]);
    await ensureEnabledBuiltinServers({ wait: false });

    expect(getCachedBuiltinToolSnapshot('builtin.a')).toEqual([]);
  });

  it('关闭时取消空闲预热定时器', async () => {
    jest.useFakeTimers();
    try {
      const { scheduleBuiltinPrewarm, shutdownBuiltinLazyService } = await import(
        '../mcpBuiltinLazyService'
      );

      scheduleBuiltinPrewarm(1_000);
      await shutdownBuiltinLazyService();
      await jest.advanceTimersByTimeAsync(2_000);

      expect(mockConnectBuiltin).not.toHaveBeenCalled();
    } finally {
      jest.useRealTimers();
    }
  });
});

export {};
