// info McpToolAdapter 内置工具就绪接入测试
// info 覆盖：工具发现显式返回就绪摘要、内置工具调用等待就绪、超时显式失败、外部 server 保持原路径

import type { McpServerConfig, McpTool } from '../types';
import type { ToolEntry } from '../../core/tools/types';
import {
  clearBuiltinToolCatalog,
  recordBuiltinToolSnapshot,
} from '../mcpBuiltinToolCatalogService';

// info 运行时依赖 mock
const mockGetTools = jest.fn();
const mockGetEphemeralConfig = jest.fn();
const mockCallTool = jest.fn();
const mockWaitForReady = jest.fn();
const mockGetRuntimeInfo = jest.fn();
// info 配置 store mock
const mockGetById = jest.fn();
const mockGetAll = jest.fn();
// info 按需连接服务 mock
const mockEnsureWithin = jest.fn();
const mockEnsureEnabled = jest.fn();
// info 工具注册表 mock
const mockGetToolRegistry = jest.fn();
// info 能力源开关 mock
const mockIsCapabilitySourceEnabledNow = jest.fn();

jest.mock('ai', () => ({
  tool: (definition: unknown) => definition,
  jsonSchema: (schema: unknown) => schema,
}));

jest.mock('../McpClientRuntime', () => ({
  McpClientRuntime: {
    getTools: (...args: unknown[]) => mockGetTools(...args),
    getEphemeralConfig: (...args: unknown[]) => mockGetEphemeralConfig(...args),
    callTool: (...args: unknown[]) => mockCallTool(...args),
    waitForReady: (...args: unknown[]) => mockWaitForReady(...args),
    getRuntimeInfo: (...args: unknown[]) => mockGetRuntimeInfo(...args),
    abortTool: jest.fn(),
  },
}));

jest.mock('../../../nodeServer/store/ai/mcp', () => ({
  McpServerStore: {
    getById: (...args: unknown[]) => mockGetById(...args),
    getAll: (...args: unknown[]) => mockGetAll(...args),
    getToolsCacheRaw: jest.fn(async () => null),
  },
}));

jest.mock('../../ide/ecosystem/capabilitySourcesService', () => ({
  isCapabilitySourceEnabledNow: (...args: unknown[]) => mockIsCapabilitySourceEnabledNow(...args),
}));

jest.mock('../mcpSourcePolicy', () => ({
  isMcpToolForcePromptBySource: () => false,
}));

jest.mock('../../core/tools', () => ({
  getToolRegistry: () => mockGetToolRegistry(),
}));

jest.mock('../mcpBuiltinLazyService', () => ({
  ensureBuiltinServerReadyWithin: (...args: unknown[]) => mockEnsureWithin(...args),
  ensureEnabledBuiltinServers: (...args: unknown[]) => mockEnsureEnabled(...args),
  MCP_BUILTIN_TOOL_READY_TIMEOUT_MS: 30_000,
}));

// info 构造内置 server 配置
function buildConfig(isBuiltin: boolean): McpServerConfig {
  return {
    id: isBuiltin ? 'builtin.a' : 'user.one',
    name: isBuiltin ? 'a' : 'one',
    transport: isBuiltin ? 'inMemory' : 'stdio',
    command: 'node',
    args: [],
    env: {},
    autoStart: true,
    autoApproveTools: [],
    disabledTools: [],
    disabledAutoApproveTools: [],
    isTrusted: true,
    sortOrder: 0,
    isActive: true,
    shareWithOpenclaw: false,
    isBuiltin,
    ...(isBuiltin ? { builtinId: 'builtin.a' } : {}),
    createdAt: 1,
    updatedAt: 1,
  };
}

// info 构造单个工具描述
function buildTool(): McpTool {
  return {
    name: 'echo',
    description: '回声工具',
    inputSchema: { type: 'object', properties: {} },
    serverId: 'builtin.a',
    serverName: 'a',
  };
}

// info 可捕获注册条目的注册表
interface RegistryMock {
  // info 已注册条目
  entries: ToolEntry[];
  // info 注册
  register: (entry: ToolEntry) => void;
  // info 按名查找
  getByName: (name: string) => ToolEntry | undefined;
  // info 全量
  getAll: () => ToolEntry[];
  // info 注销
  deregister: jest.Mock;
}

// info 创建注册表 mock
function createRegistry(): RegistryMock {
  const registry: RegistryMock = {
    entries: [],
    register: (entry) => {
      registry.entries.push(entry);
    },
    getByName: (name) => registry.entries.find((entry) => entry.name === name),
    getAll: () => registry.entries,
    deregister: jest.fn(),
  };
  return registry;
}

describe('McpToolAdapter 内置工具就绪', () => {
  let registry: RegistryMock;

  beforeEach(() => {
    jest.clearAllMocks();
    clearBuiltinToolCatalog();
    registry = createRegistry();
    mockGetToolRegistry.mockReturnValue(registry);
    mockGetTools.mockReturnValue([buildTool()]);
    mockGetEphemeralConfig.mockReturnValue(undefined);
    mockGetById.mockResolvedValue(buildConfig(true));
    mockGetAll.mockResolvedValue([buildConfig(true)]);
    mockGetRuntimeInfo.mockReturnValue({ serverId: 'builtin.a', status: 'connected' });
    mockIsCapabilitySourceEnabledNow.mockReturnValue(true);
    mockWaitForReady.mockResolvedValue({ serverId: 'user.one', status: 'connected' });
    mockCallTool.mockResolvedValue({
      content: [{ type: 'text', text: 'ok' }],
      isError: false,
    });
  });

  // info 取出单个注册工具的 execute
  function firstExecute(): {
    execute: (input: unknown, options?: { toolCallId?: string }) => Promise<{ isError: boolean }>;
  } {
    const entry = registry.entries[0];
    expect(entry).toBeDefined();
    return entry.tool as {
      execute: (input: unknown, options?: { toolCallId?: string }) => Promise<{ isError: boolean }>;
    };
  }

  it('工具发现显式返回内置就绪摘要', async () => {
    mockEnsureEnabled.mockResolvedValue({
      total: 1,
      ready: [],
      failed: [],
      timedOut: ['builtin.a'],
    });
    const { syncMcpToolsToRegistry } = await import('../McpToolAdapter');

    const result = await syncMcpToolsToRegistry();

    expect(mockEnsureEnabled).toHaveBeenCalledTimes(1);
    expect(mockEnsureEnabled).toHaveBeenCalledWith({ wait: false });
    expect(result.builtin?.timedOut).toEqual(['builtin.a']);
    expect(registry.entries).toHaveLength(1);
  });

  it('内置 server 未连接时用已知快照立即注册工具，不等待连接', async () => {
    mockEnsureEnabled.mockResolvedValue({
      total: 1,
      ready: [],
      failed: [],
      timedOut: ['builtin.a'],
    });
    mockGetRuntimeInfo.mockReturnValue({ serverId: 'builtin.a', status: 'disconnected' });
    recordBuiltinToolSnapshot('builtin.a', [buildTool()]);
    const { syncMcpToolsToRegistry } = await import('../McpToolAdapter');

    await syncMcpToolsToRegistry();

    expect(registry.entries).toHaveLength(1);
    expect(mockEnsureWithin).not.toHaveBeenCalled();
  });

  it('内置 server 未连接且无已知快照时不注册占位工具', async () => {
    mockEnsureEnabled.mockResolvedValue({
      total: 1,
      ready: [],
      failed: [],
      timedOut: ['builtin.a'],
    });
    mockGetRuntimeInfo.mockReturnValue({ serverId: 'builtin.a', status: 'disconnected' });
    const { syncMcpToolsToRegistry } = await import('../McpToolAdapter');

    await syncMcpToolsToRegistry();

    expect(registry.entries).toHaveLength(0);
    expect(mockEnsureWithin).not.toHaveBeenCalled();
  });

  it('内置工具调用先等待按需就绪再执行', async () => {
    mockEnsureWithin.mockResolvedValue({ state: 'ready', toolCount: 1 });
    const { registerMcpTools } = await import('../McpToolAdapter');
    await registerMcpTools('builtin.a');

    const result = await firstExecute().execute({ q: 'hi' }, { toolCallId: 'call-1' });

    expect(mockEnsureWithin).toHaveBeenCalledWith('builtin.a', 30_000);
    expect(mockCallTool).toHaveBeenCalledWith(
      'builtin.a',
      'echo',
      { q: 'hi' },
      expect.stringContaining('call-1'),
    );
    expect(result.isError).toBe(false);
  });

  it('内置工具就绪超时显式失败且不发起调用', async () => {
    mockEnsureWithin.mockResolvedValue({ state: 'timeout' });
    const { registerMcpTools } = await import('../McpToolAdapter');
    await registerMcpTools('builtin.a');

    await expect(firstExecute().execute({}, { toolCallId: 'call-2' })).rejects.toThrow(
      /就绪超时/,
    );
    expect(mockCallTool).not.toHaveBeenCalled();
  });

  it('内置工具连接失败显式抛出原因', async () => {
    mockEnsureWithin.mockResolvedValue({ state: 'failed', error: '工厂不可用' });
    const { registerMcpTools } = await import('../McpToolAdapter');
    await registerMcpTools('builtin.a');

    await expect(firstExecute().execute({}, { toolCallId: 'call-3' })).rejects.toThrow(
      /工厂不可用/,
    );
    expect(mockCallTool).not.toHaveBeenCalled();
  });

  it('外部 server 仍走 waitForReady 路径', async () => {
    mockGetById.mockResolvedValue(buildConfig(false));
    mockGetTools.mockReturnValue([
      {
        name: 'echo',
        description: '回声工具',
        inputSchema: { type: 'object', properties: {} },
        serverId: 'user.one',
        serverName: 'one',
      },
    ]);
    const { registerMcpTools } = await import('../McpToolAdapter');
    await registerMcpTools('user.one');

    await firstExecute().execute({}, { toolCallId: 'call-4' });

    expect(mockWaitForReady).toHaveBeenCalledWith('user.one');
    expect(mockEnsureWithin).not.toHaveBeenCalled();
    expect(mockCallTool).toHaveBeenCalledTimes(1);
  });
});

export {};
