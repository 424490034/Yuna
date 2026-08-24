// info externalMcpBridge 桥接模块测试
// info 验证：ListTools 读缓存不阻塞、冷缓存触发非阻塞连接、callTool 转发、订阅生命周期

jest.mock('../../mcp/McpClientRuntime', () => {
  return {
    McpClientRuntime: {
      listToolsFromCache: jest.fn(),
      getRuntimeInfo: jest.fn(),
      connect: jest.fn(),
      callTool: jest.fn(),
      listDiscoveredResources: jest.fn(),
      listDiscoveredPrompts: jest.fn(),
      getPrompt: jest.fn(),
      onToolsCacheUpdated: jest.fn(),
    },
  };
});

import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { McpClientRuntime } from '../../mcp/McpClientRuntime';
import { createExternalMcpBridgeServer } from '../externalMcpBridge';

// info 类型收窄的 mock 访问器
const mockedRuntime = McpClientRuntime as jest.Mocked<
  typeof McpClientRuntime
>;

// info 建立 client ↔ bridge 的 inMemory 连接，返回已连接的 client 与 bridge
async function connectBridge(
  serverId: string,
  serverName: string,
): Promise<{ client: Client; bridge: ReturnType<typeof createExternalMcpBridgeServer> }> {
  const bridge = createExternalMcpBridgeServer(serverId, serverName);
  const [clientTransport, serverTransport] =
    InMemoryTransport.createLinkedPair();
  const client = new Client(
    { name: 'test-client', version: '0.0.1' },
    { capabilities: {} },
  );
  await Promise.all([
    client.connect(clientTransport),
    bridge.connect(serverTransport),
  ]);
  return { client, bridge };
}

describe('createExternalMcpBridgeServer', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('ListTools 读缓存并剥离平台内部字段', async () => {
    mockedRuntime.listToolsFromCache.mockReturnValue([
      {
        name: 'fs-ls',
        description: '列目录',
        inputSchema: { type: 'object' },
        serverId: 'srv-1',
        serverName: 'ext-fs',
      },
    ]);
    const { client } = await connectBridge('srv-1', 'ext-fs');
    const result = await client.listTools();
    expect(result.tools).toEqual([
      {
        name: 'fs-ls',
        description: '列目录',
        inputSchema: { type: 'object' },
      },
    ]);
    expect(mockedRuntime.listToolsFromCache).toHaveBeenCalledWith('srv-1');
    await client.close();
  });

  it('冷缓存 + disconnected 时触发非阻塞连接', async () => {
    mockedRuntime.listToolsFromCache.mockReturnValue([]);
    mockedRuntime.getRuntimeInfo.mockReturnValue({
      serverId: 'srv-1',
      status: 'disconnected',
    } as never);
    mockedRuntime.connect.mockResolvedValue({
      serverId: 'srv-1',
      status: 'connected',
    } as never);
    const { client } = await connectBridge('srv-1', 'ext-fs');
    const result = await client.listTools();
    expect(result.tools).toEqual([]);
    // info 非阻塞连接已被触发（不等结果）
    expect(mockedRuntime.connect).toHaveBeenCalledWith('srv-1');
    await client.close();
  });

  it('callTool 转发到 McpClientRuntime 并透传结果', async () => {
    mockedRuntime.listToolsFromCache.mockReturnValue([]);
    mockedRuntime.callTool.mockResolvedValue({
      content: [{ type: 'text', text: 'ok' }],
    } as never);
    const { client } = await connectBridge('srv-1', 'ext-fs');
    const result = await client.callTool({
      name: 'fs-ls',
      arguments: { path: '/tmp' },
    });
    expect(mockedRuntime.callTool).toHaveBeenCalledWith(
      'srv-1',
      'fs-ls',
      { path: '/tmp' },
      undefined,
      undefined,
    );
    expect(result.content).toEqual([{ type: 'text', text: 'ok' }]);
    await client.close();
  });

  it('工具缓存更新订阅：初始化时订阅、关闭时销毁', async () => {
    const dispose = jest.fn();
    const listeners: Array<(serverId: string) => void> = [];
    mockedRuntime.onToolsCacheUpdated.mockImplementation((listener) => {
      listeners.push(listener);
      return dispose;
    });
    const { client, bridge } = await connectBridge('srv-1', 'ext-fs');

    // info inMemory connect 完成即触发 oninitialized，订阅应已建立
    expect(listeners.length).toBe(1);

    // info 缓存更新回调应触发 sendToolListChanged（通过 client 收到 tools/list_changed 或无异常即可）
    listeners[0]('srv-1');
    await new Promise((resolve) => setTimeout(resolve, 10));

    // info 关闭 transport 触发 onclose，销毁订阅
    await client.close();
    expect(dispose).toHaveBeenCalled();
    void bridge;
  });
});
