/**
 * @jest-environment node
 */
// info MCP JSON-RPC 代理测试：初始化 / 工具列表 / 工具调用 / 通知 / 错误分支

import {
  handleMcpJsonRpc,
  isMcpJsonRpcRequest,
  MCP_PROXY_SERVER_INFO,
  type McpProxyDeps,
} from '../mcpJsonRpc';

// info 运行时桩：固定工具清单与调用结果
function makeDeps(overrides: Partial<McpProxyDeps> = {}): McpProxyDeps {
  return {
    listTools: async () => [
      {
        name: 'echo',
        description: '回显文本',
        inputSchema: { type: 'object', properties: { text: { type: 'string' } } },
      },
    ],
    callTool: async (_serverId, toolName, args) => ({
      content: [{ type: 'text', text: `${toolName}:${JSON.stringify(args)}` }],
    }),
    ...overrides,
  };
}

describe('isMcpJsonRpcRequest', () => {
  it('识别合法请求，拒绝缺字段与非法版本', () => {
    expect(isMcpJsonRpcRequest({ jsonrpc: '2.0', method: 'ping' })).toBe(true);
    expect(isMcpJsonRpcRequest({ jsonrpc: '1.0', method: 'ping' })).toBe(false);
    expect(isMcpJsonRpcRequest({ jsonrpc: '2.0' })).toBe(false);
    expect(isMcpJsonRpcRequest(null)).toBe(false);
  });
});

describe('handleMcpJsonRpc', () => {
  it('非法请求体返回 -32700', async () => {
    const result = await handleMcpJsonRpc('srv', { foo: 'bar' }, makeDeps());
    expect(result.status).toBe(400);
    expect(result.body).toMatchObject({ error: { code: -32700 } });
  });

  it('initialize 返回协议版本与实现信息', async () => {
    const result = await handleMcpJsonRpc(
      'srv',
      { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-03-26' } },
      makeDeps(),
    );
    expect(result.status).toBe(200);
    expect(result.body).toMatchObject({
      jsonrpc: '2.0',
      id: 1,
      result: {
        protocolVersion: '2025-03-26',
        capabilities: { tools: { listChanged: false } },
        serverInfo: MCP_PROXY_SERVER_INFO,
      },
    });
  });

  it('initialize 未声明版本时使用默认版本', async () => {
    const result = await handleMcpJsonRpc('srv', { jsonrpc: '2.0', id: 2, method: 'initialize' }, makeDeps());
    expect((result.body as { result: { protocolVersion: string } }).result.protocolVersion).toBe('2024-11-05');
  });

  it('通知类请求返回 202 且无响应体', async () => {
    const result = await handleMcpJsonRpc(
      'srv',
      { jsonrpc: '2.0', method: 'notifications/initialized' },
      makeDeps(),
    );
    expect(result.status).toBe(202);
    expect(result.body).toBeNull();
  });

  it('ping 返回空结果', async () => {
    const result = await handleMcpJsonRpc('srv', { jsonrpc: '2.0', id: 3, method: 'ping' }, makeDeps());
    expect(result.body).toMatchObject({ id: 3, result: {} });
  });

  it('tools/list 映射运行时的工具清单', async () => {
    const result = await handleMcpJsonRpc('srv', { jsonrpc: '2.0', id: 4, method: 'tools/list' }, makeDeps());
    expect(result.body).toMatchObject({
      result: {
        tools: [
          {
            name: 'echo',
            description: '回显文本',
            inputSchema: { type: 'object', properties: { text: { type: 'string' } } },
          },
        ],
      },
    });
  });

  it('tools/call 透传参数并返回内容', async () => {
    const result = await handleMcpJsonRpc(
      'srv',
      { jsonrpc: '2.0', id: 5, method: 'tools/call', params: { name: 'echo', arguments: { text: 'hi' } } },
      makeDeps(),
    );
    expect(result.body).toMatchObject({
      id: 5,
      result: { content: [{ type: 'text', text: 'echo:{"text":"hi"}' }] },
    });
  });

  it('tools/call 标记错误结果', async () => {
    const deps = makeDeps({ callTool: async () => ({ content: [], isError: true }) });
    const result = await handleMcpJsonRpc(
      'srv',
      { jsonrpc: '2.0', id: 6, method: 'tools/call', params: { name: 'boom' } },
      deps,
    );
    expect(result.body).toMatchObject({ result: { content: [], isError: true } });
  });

  it('tools/call 缺工具名返回 -32602', async () => {
    const result = await handleMcpJsonRpc(
      'srv',
      { jsonrpc: '2.0', id: 7, method: 'tools/call', params: {} },
      makeDeps(),
    );
    expect(result.body).toMatchObject({ id: 7, error: { code: -32602 } });
  });

  it('未知方法返回 -32601', async () => {
    const result = await handleMcpJsonRpc('srv', { jsonrpc: '2.0', id: 8, method: 'resources/list' }, makeDeps());
    expect(result.body).toMatchObject({ id: 8, error: { code: -32601 } });
  });
});
