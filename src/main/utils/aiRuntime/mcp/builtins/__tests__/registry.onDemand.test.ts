// info 内置 server 注册表按需创建测试
// info 覆盖：autoStart=false 的 github 可按需创建并复用、会话级实例直接按定义创建、名称映射含 github

// info 内置 server 工厂替身
const mockCreateServer = jest.fn();

// info mock 内置定义（仅保留按需 github 与常驻 memory 用于对照）
jest.mock('../defaults', () => ({
  BUILTIN_SERVER_DEFS: [
    {
      builtinId: 'builtin.github',
      name: 'github',
      displayName: 'GitHub CLI',
      description: 'github',
      transport: 'inMemory',
      autoStart: false,
      defaultAutoApproveTools: [],
      factory: () => mockCreateServer(),
    },
    {
      builtinId: 'builtin.memory',
      name: 'memory',
      displayName: '记忆',
      description: 'memory',
      transport: 'inMemory',
      autoStart: true,
      defaultAutoApproveTools: [],
      factory: () => mockCreateServer(),
    },
  ],
}));

// info 构造可连接/关闭的假 McpServer
function createFakeServer(): { connect: jest.Mock; close: jest.Mock } {
  return {
    connect: jest.fn(() => Promise.resolve()),
    close: jest.fn(() => Promise.resolve()),
  };
}

describe('BuiltinMcpRegistry 按需创建', () => {
  beforeEach(() => {
    jest.resetModules();
    mockCreateServer.mockReset();
    mockCreateServer.mockImplementation(() => Promise.resolve(createFakeServer()));
  });

  it('autoStart=false 的 github 可通过 getOrCreate 创建并复用实例', async () => {
    const { BuiltinMcpRegistry } = await import('../registry');
    const first = await BuiltinMcpRegistry.getOrCreate('builtin.github');
    expect(first).toBeDefined();
    expect(mockCreateServer).toHaveBeenCalledTimes(1);
    expect(BuiltinMcpRegistry.has('builtin.github')).toBe(true);

    const second = await BuiltinMcpRegistry.getOrCreate('builtin.github');
    expect(second).toBe(first);
    expect(mockCreateServer).toHaveBeenCalledTimes(1);
  });

  it('createSessionInstance 未预创建时按定义创建全新实例', async () => {
    const { BuiltinMcpRegistry } = await import('../registry');
    expect(BuiltinMcpRegistry.has('builtin.github')).toBe(false);
    const sessionServer = await BuiltinMcpRegistry.createSessionInstance('builtin.github');
    expect(sessionServer).toBeDefined();
    expect(mockCreateServer).toHaveBeenCalledTimes(1);
    // info 会话实例不登记到全局注册表
    expect(BuiltinMcpRegistry.has('builtin.github')).toBe(false);
  });

  it('canCreate 识别 github 可创建、未知 id 不可创建', async () => {
    const { BuiltinMcpRegistry } = await import('../registry');
    expect(BuiltinMcpRegistry.canCreate('builtin.github')).toBe(true);
    expect(BuiltinMcpRegistry.canCreate('builtin.unknown')).toBe(false);
  });

  it('会话挂载名称映射补齐 github', async () => {
    const { resolveBuiltinIdForServerName } = await import(
      '../../../runtimes/agentMcpServers'
    );
    expect(resolveBuiltinIdForServerName('github')).toBe('builtin.github');
    expect(resolveBuiltinIdForServerName('GitHub')).toBe('builtin.github');
  });
});
