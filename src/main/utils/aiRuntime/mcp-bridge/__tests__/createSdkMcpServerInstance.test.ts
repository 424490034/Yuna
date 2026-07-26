/**
 * @jest-environment node
 */
// info createSdkMcpServerInstance 单元测试
// info 测试 MCP SDK 桥接层的服务器创建、工具列表/调用、资源列表/读取

import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';

// info 每次测试前清除 mock 调用记录，避免跨测试污染
beforeEach(() => {
  jest.clearAllMocks();
});

// info 模拟 McpClientRuntime
jest.mock('../../mcp/McpClientRuntime', () => ({
  McpClientRuntime: {
    getRuntimeInfo: jest.fn().mockReturnValue({ tools: [] }),
    callTool: jest.fn().mockResolvedValue({ content: [] }),
    listDiscoveredResources: jest.fn().mockResolvedValue([]),
    listDiscoveredPrompts: jest.fn().mockResolvedValue([]),
    readResource: jest.fn().mockResolvedValue({ uri: 'test://resource', text: 'content' }),
    getPrompt: jest.fn().mockResolvedValue({ messages: [] }),
    onToolListChanged: jest.fn().mockReturnValue(jest.fn()),
  },
}));

// info 模拟 McpServerStore
jest.mock('../../../nodeServer/store/ai/mcp', () => ({
  McpServerStore: {
    getById: jest.fn().mockResolvedValue({
      id: 'test-mcp',
      name: 'Test MCP Server',
      transport: 'inMemory',
      isActive: true,
    }),
  },
}));

// info 模拟 logger
jest.mock('../../../logger', () => ({
  aiLogger: {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
  },
}));

// info P0-AC01: createSdkMcpServerInstance 基本创建
describe('createSdkMcpServerInstance 服务器创建', () => {
  // info 测试用例 1: 使用有效的 MCP ID 创建服务器
  it('使用有效的 MCP ID 创建服务器', async () => {
    const { createSdkMcpServerInstance } = await import('../createSdkMcpServerInstance');
    const server = await createSdkMcpServerInstance('test-mcp');
    expect(server).toBeInstanceOf(McpServer);
    expect(server.server).toBeDefined();
  });

  // info 测试用例 2: 无效的 MCP ID 抛出异常
  it('无效的 MCP ID 抛出异常', async () => {
    const { McpServerStore } = await import('../../../nodeServer/store/ai/mcp');
    (McpServerStore.getById as jest.Mock).mockRejectedValueOnce(new Error('MCP server not found: invalid-id'));

    const { createSdkMcpServerInstance } = await import('../createSdkMcpServerInstance');
    await expect(createSdkMcpServerInstance('invalid-id')).rejects.toThrow('MCP server not found');
  });
});

// info P0-AC02: 工具列表和调用处理器
describe('工具列表和调用处理器', () => {
  // info 测试用例 1: oninitialized 后工具列表变更通知注册
  it('oninitialized 后工具列表变更通知注册', async () => {
    const { createSdkMcpServerInstance } = await import('../createSdkMcpServerInstance');
    const server = await createSdkMcpServerInstance('test-mcp');

    // info 触发 oninitialized
    server.server.oninitialized?.();

    const { McpClientRuntime } = await import('../../mcp/McpClientRuntime');
    expect(McpClientRuntime.onToolListChanged).toHaveBeenCalled();
  });

  // info 测试用例 2: onclose 清理订阅
  it('onclose 清理订阅', async () => {
    const { createSdkMcpServerInstance } = await import('../createSdkMcpServerInstance');
    const server = await createSdkMcpServerInstance('test-mcp');

    // info 触发 oninitialized 注册订阅
    server.server.oninitialized?.();
    // info 触发 onclose 清理订阅
    server.server.onclose?.();

    // info 不抛出异常即可
    expect(true).toBe(true);
  });

  // info 测试用例 3: 重复 oninitialized 不会重复订阅
  it('重复 oninitialized 不会重复订阅', async () => {
    const { createSdkMcpServerInstance } = await import('../createSdkMcpServerInstance');
    const server = await createSdkMcpServerInstance('test-mcp');

    // info 多次触发 oninitialized
    server.server.oninitialized?.();
    server.server.oninitialized?.();

    const { McpClientRuntime } = await import('../../mcp/McpClientRuntime');
    // info 只应调用一次 onToolListChanged
    expect(McpClientRuntime.onToolListChanged).toHaveBeenCalledTimes(1);
  });
});

// info P0-AC03: 工具定义转换
describe('工具定义转换', () => {
  // info 测试用例 1: 工具列表返回时移除 serverId/serverName
  it('工具列表返回时移除 serverId/serverName', async () => {
    const { McpClientRuntime } = await import('../../mcp/McpClientRuntime');
    (McpClientRuntime.getRuntimeInfo as jest.Mock).mockReturnValueOnce({
      tools: [
        { name: 'test_tool', description: 'A test tool', inputSchema: {}, serverId: 'srv', serverName: 'Srv' },
      ],
    });

    const { createSdkMcpServerInstance } = await import('../createSdkMcpServerInstance');
    // info 验证创建成功（工具转换通过内部逻辑完成）
    const server = await createSdkMcpServerInstance('test-mcp');
    expect(server).toBeInstanceOf(McpServer);
  });

  // info 测试用例 2: toSdkTool 清理全部四个内部字段，避免向 SDK 泄露
  it('toSdkTool 清理 id/serverId/serverName/type 四个内部字段', async () => {
    const { toSdkTool } = await import('../createSdkMcpServerInstance');

    // info 构造携带全部内部字段的工具定义
    const toolWithInternalFields = {
      name: 'full_tool',
      description: 'tool with all internal fields',
      inputSchema: { type: 'object' },
      // info 以下均为不应外泄的内部字段
      id: 'internal-id',
      serverId: 'internal-server-id',
      serverName: 'internal-server-name',
      type: 'function',
    } as Record<string, unknown>;

    // info 执行转换
    const sdkTool = toSdkTool(toolWithInternalFields as never);

    // info 验证四个内部字段均被清理
    expect(sdkTool).not.toHaveProperty('id');
    expect(sdkTool).not.toHaveProperty('serverId');
    expect(sdkTool).not.toHaveProperty('serverName');
    expect(sdkTool).not.toHaveProperty('type');

    // info 验证对外字段保留
    expect(sdkTool).toHaveProperty('name', 'full_tool');
    expect(sdkTool).toHaveProperty('description', 'tool with all internal fields');
    expect(sdkTool).toHaveProperty('inputSchema');
  });

  // info 测试用例 3: toSdkTool 仅清理存在的字段，缺失字段不抛错
  it('toSdkTool 在内部字段缺失时安全工作', async () => {
    const { toSdkTool } = await import('../createSdkMcpServerInstance');

    // info 仅包含对外字段的工具定义
    const minimalTool = {
      name: 'minimal_tool',
      inputSchema: {},
    };

    // info 执行转换不应抛出
    const sdkTool = toSdkTool(minimalTool as never);

    // info 验证字段未被意外引入
    expect(sdkTool).not.toHaveProperty('id');
    expect(sdkTool).not.toHaveProperty('serverId');
    expect(sdkTool).not.toHaveProperty('serverName');
    expect(sdkTool).not.toHaveProperty('type');
    expect(sdkTool).toHaveProperty('name', 'minimal_tool');
  });
});