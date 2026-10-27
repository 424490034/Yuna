/**
 * @jest-environment node
 */
// info McpClientRuntime.callTool 单元测试
// info 覆盖:P1-1 进度上报(onProgress 回调 + IPC 广播) / P1-2 structuredContent / P1-3 长时运行超时策略

// info mock logger 避免 Electron 依赖链加载失败
jest.mock('../../../logger', () => ({
  aiLogger: {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
  },
}));

// info mock ServerLogBuffer 避免真实文件操作
jest.mock('../ServerLogBuffer', () => ({
  mcpServerLogBuffer: {
    append: jest.fn(),
    get: jest.fn().mockReturnValue([]),
    clearAll: jest.fn(),
  },
}));

// info mock McpServerStore 避免数据库依赖
jest.mock('../../../nodeServer/store/ai/mcp', () => ({
  McpServerStore: {
    getById: jest.fn().mockResolvedValue(null),
    getAll: jest.fn().mockResolvedValue([]),
    updateConfig: jest.fn().mockResolvedValue(undefined),
  },
}));

// info mock transport 创建函数,避免真实网络连接
jest.mock('../transport/index', () => ({
  createTransport: jest.fn().mockRejectedValue(new Error('test-mock')),
}));

import { McpClientRuntime } from '../McpClientRuntime';
import type { RequestOptions } from '@modelcontextprotocol/sdk/shared/protocol.js';
import type { Progress } from '@modelcontextprotocol/sdk/types.js';
import type { McpCallToolResponse, McpContentPart, McpTool } from '../types';

// info mock client 类型(运行时只需 callTool 方法)
interface MockClient {
  callTool: jest.Mock;
}

// info 访问 McpClientRuntime 内部状态的类型桥接(运行时访问私有属性用于测试)
interface McpClientRuntimeInternals {
  servers: Map<string, {
    config: {
      id: string;
      name: string;
      isBuiltin?: boolean;
      isTrusted?: boolean;
      transport?: string;
      timeout?: number;
      longRunning?: boolean;
      disabledTools?: string[];
    };
    client: MockClient | null;
    status: string;
    tools: McpTool[];
    reconnectAttempts: number;
    reconnectTimer: ReturnType<typeof setTimeout> | null;
    healthCheckTimer: ReturnType<typeof setInterval> | null;
    resources: unknown[];
    prompts: unknown[];
    lastError: string | null;
    version: string | null;
  }>;
  activeToolCalls: Map<string, AbortController>;
  broadcastToolCallProgress: (payload: { callId: string; progress: number }) => Promise<void>;
}

// info 获取内部状态
function getInternals(): McpClientRuntimeInternals {
  return McpClientRuntime as unknown as McpClientRuntimeInternals;
}

// info 在 servers Map 中手动注入一个 managed server 条目(绕过连接流程)
function injectManagedServer(
  serverId: string,
  options: {
    client?: MockClient | null;
    longRunning?: boolean;
    timeout?: number;
    disabledTools?: string[];
  } = {},
): void {
  const internals = getInternals();
  internals.servers.set(serverId, {
    config: {
      id: serverId,
      name: `test-${serverId}`,
      isBuiltin: false,
      isTrusted: true,
      transport: 'stdio',
      longRunning: options.longRunning,
      timeout: options.timeout,
      disabledTools: options.disabledTools ?? [],
    },
    client: options.client ?? null,
    status: 'connected',
    tools: [],
    reconnectAttempts: 0,
    reconnectTimer: null,
    healthCheckTimer: null,
    resources: [],
    prompts: [],
    lastError: null,
    version: null,
  });
}

// info 构造 mock client,可指定返回结果和是否触发进度回调
function makeMockClient(
  result: { content?: McpContentPart[]; structuredContent?: unknown; isError?: boolean } = {},
  options: { triggerProgress?: { progress: number; total?: number } } = {},
): MockClient {
  return {
    callTool: jest.fn().mockImplementation(
      (_req: unknown, _schema: unknown, opts: RequestOptions) => {
        // info 模拟 SDK 在调用过程中触发进度回调
        if (options.triggerProgress && opts.onprogress) {
          const payload = {
            progress: options.triggerProgress.progress,
            ...(options.triggerProgress.total !== undefined
              ? { total: options.triggerProgress.total }
              : {}),
          } as unknown as Progress;
          opts.onprogress(payload);
        }
        return Promise.resolve({
          content: result.content ?? [{ type: 'text' as const, text: 'ok' }],
          structuredContent: result.structuredContent,
          isError: result.isError ?? false,
        });
      },
    ),
  };
}

// info 每个测试后清理内部状态,避免单例状态泄漏
afterEach(() => {
  const internals = getInternals();
  internals.servers.clear();
  internals.activeToolCalls.clear();
  jest.restoreAllMocks();
});

// info P1-2: structuredContent 返回
describe('P1-2: callTool 返回 structuredContent', () => {
  // info 测试用例 1: server 返回 structuredContent 时透传到响应
  it('server 返回 structuredContent 时透传到响应', async () => {
    const structured = { rows: [{ id: 1 }], count: 1 };
    const mockClient = makeMockClient({ structuredContent: structured });
    injectManagedServer('srv-sc-1', { client: mockClient });

    const result = await McpClientRuntime.callTool('srv-sc-1', 'query', {});

    expect(result.structuredContent).toEqual(structured);
    expect(result.content).toEqual([{ type: 'text', text: 'ok' }]);
    expect(result.isError).toBe(false);
  });

  // info 测试用例 2: server 未返回 structuredContent 时为 undefined
  it('server 未返回 structuredContent 时响应中为 undefined', async () => {
    const mockClient = makeMockClient({});
    injectManagedServer('srv-sc-2', { client: mockClient });

    const result = await McpClientRuntime.callTool('srv-sc-2', 'query', {});

    expect(result.structuredContent).toBeUndefined();
  });

  // info 测试用例 3: structuredContent 为对象时类型正确(MCP 2025-06-18 规范)
  it('structuredContent 为嵌套对象时完整透传', async () => {
    const structured = { result: { items: [1, 2, 3], meta: { page: 1 } } };
    const mockClient = makeMockClient({ structuredContent: structured });
    injectManagedServer('srv-sc-3', { client: mockClient });

    const result = await McpClientRuntime.callTool('srv-sc-3', 'query', {});

    expect(result.structuredContent).toEqual(structured);
  });
});

// info P1-1: 进度上报
describe('P1-1: callTool 进度上报', () => {
  // info 测试用例 1: onProgress 回调在 SDK 触发 onprogress 时被调用,携带 0-1 比率
  it('onProgress 回调在 SDK 进度通知时被调用,携带 progress/total 比率', async () => {
    const mockClient = makeMockClient(
      {},
      { triggerProgress: { progress: 50, total: 100 } },
    );
    injectManagedServer('srv-prog-1', { client: mockClient });

    const received: number[] = [];
    await McpClientRuntime.callTool('srv-prog-1', 'longTask', {}, 'call-1', (ratio) => {
      received.push(ratio);
    });

    expect(received).toEqual([0.5]);
  });

  // info 测试用例 2: total 缺失/为 0 时分母退化为 1，比率 clamp 到 [0,1] 防越界
  it('total 为 0 时比率退化按 progress/1 计算并 clamp 到 1', async () => {
    const mockClient = makeMockClient(
      {},
      { triggerProgress: { progress: 3, total: 0 } },
    );
    injectManagedServer('srv-prog-2', { client: mockClient });

    const received: number[] = [];
    await McpClientRuntime.callTool('srv-prog-2', 'longTask', {}, 'call-2', (ratio) => {
      received.push(ratio);
    });

    // info total=0 -> 3/(0||1)=3 → clamp 到 1（比率语义 0-1，越界值会误导进度展示）
    expect(received).toEqual([1]);
  });

  // info 测试用例 3: 不传 onProgress 时 SDK 触发进度不抛错
  it('不传 onProgress 时 SDK 进度通知静默处理', async () => {
    const mockClient = makeMockClient(
      {},
      { triggerProgress: { progress: 1, total: 2 } },
    );
    injectManagedServer('srv-prog-3', { client: mockClient });

    await expect(
      McpClientRuntime.callTool('srv-prog-3', 'longTask', {}),
    ).resolves.toBeDefined();
  });

  // info 测试用例 4: 进度通过 IPC 广播(broadcastToolCallProgress 被调用)
  it('进度通知触发 IPC 广播 broadcastToolCallProgress', async () => {
    const mockClient = makeMockClient(
      {},
      { triggerProgress: { progress: 25, total: 100 } },
    );
    injectManagedServer('srv-prog-4', { client: mockClient });

    // info spy 私有方法 broadcastToolCallProgress,避免动态 import electron
    const internals = getInternals();
    const broadcastSpy = jest
      .spyOn(internals, 'broadcastToolCallProgress')
      .mockResolvedValue(undefined);

    await McpClientRuntime.callTool('srv-prog-4', 'longTask', {}, 'call-broadcast', () => {});

    expect(broadcastSpy).toHaveBeenCalledTimes(1);
    // info 载荷含比率与服务端 total（展示计数用）
    expect(broadcastSpy).toHaveBeenCalledWith({
      callId: 'call-broadcast',
      progress: 0.25,
      total: 100,
    });
  });

  // info 测试用例 5: onProgress 回调抛错时不影响后续广播与调用结果
  it('onProgress 回调抛错时静默处理,不影响调用结果', async () => {
    const mockClient = makeMockClient(
      { structuredContent: { ok: true } },
      { triggerProgress: { progress: 1, total: 4 } },
    );
    injectManagedServer('srv-prog-5', { client: mockClient });

    const throwingCb = jest.fn(() => { throw new Error('callback boom'); });

    const result = await McpClientRuntime.callTool('srv-prog-5', 'longTask', {}, 'call-5', throwingCb);

    // info 调用结果不受回调异常影响
    expect(result.structuredContent).toEqual({ ok: true });
    expect(throwingCb).toHaveBeenCalled();
  });
});

// info P1-3: 长时运行超时策略
describe('P1-3: 长时运行超时策略', () => {
  // info 测试用例 1: longRunning=true 启用 resetTimeoutOnProgress + 10 分钟 maxTotalTimeout
  it('longRunning=true 启用 resetTimeoutOnProgress 与 10 分钟 maxTotalTimeout', async () => {
    const mockClient = makeMockClient();
    injectManagedServer('srv-long-1', { client: mockClient, longRunning: true });

    await McpClientRuntime.callTool('srv-long-1', 'task', {});

    const requestOptions = mockClient.callTool.mock.calls[0][2] as RequestOptions;
    expect(requestOptions.resetTimeoutOnProgress).toBe(true);
    expect(requestOptions.maxTotalTimeout).toBe(10 * 60 * 1000);
  });

  // info 测试用例 2: longRunning 未设置时 resetTimeoutOnProgress=false 且无 maxTotalTimeout
  it('longRunning 未设置时 resetTimeoutOnProgress=false 且无 maxTotalTimeout', async () => {
    const mockClient = makeMockClient();
    injectManagedServer('srv-long-2', { client: mockClient });

    await McpClientRuntime.callTool('srv-long-2', 'task', {});

    const requestOptions = mockClient.callTool.mock.calls[0][2] as RequestOptions;
    expect(requestOptions.resetTimeoutOnProgress).toBe(false);
    expect(requestOptions.maxTotalTimeout).toBeUndefined();
  });

  // info 测试用例 3: 自定义 timeout 透传到 RequestOptions.timeout
  it('自定义 timeout 透传到 RequestOptions.timeout', async () => {
    const mockClient = makeMockClient();
    injectManagedServer('srv-long-3', { client: mockClient, timeout: 30000 });

    await McpClientRuntime.callTool('srv-long-3', 'task', {});

    const requestOptions = mockClient.callTool.mock.calls[0][2] as RequestOptions;
    expect(requestOptions.timeout).toBe(30000);
  });

  // info 测试用例 4: 未配置 timeout 时默认 60s
  it('未配置 timeout 时默认 60000ms', async () => {
    const mockClient = makeMockClient();
    injectManagedServer('srv-long-4', { client: mockClient });

    await McpClientRuntime.callTool('srv-long-4', 'task', {});

    const requestOptions = mockClient.callTool.mock.calls[0][2] as RequestOptions;
    expect(requestOptions.timeout).toBe(60_000);
  });

  // info 测试用例 5: RequestOptions.signal 始终传递(支持 abortTool)
  it('RequestOptions.signal 始终传递以支持 abortTool', async () => {
    const mockClient = makeMockClient();
    injectManagedServer('srv-long-5', { client: mockClient });

    await McpClientRuntime.callTool('srv-long-5', 'task', {});

    const requestOptions = mockClient.callTool.mock.calls[0][2] as RequestOptions;
    expect(requestOptions.signal).toBeInstanceOf(AbortSignal);
  });

  // info 测试用例 6: longRunning=true 且进度触发时 resetTimeoutOnProgress 生效(SDK 行为模拟)
  it('longRunning=true 时进度回调触发,验证 onprogress 已注入 RequestOptions', async () => {
    const mockClient = makeMockClient(
      {},
      { triggerProgress: { progress: 40, total: 100 } },
    );
    injectManagedServer('srv-long-6', { client: mockClient, longRunning: true });

    const received: number[] = [];
    await McpClientRuntime.callTool('srv-long-6', 'task', {}, 'call-long-6', (r) => {
      received.push(r);
    });

    const requestOptions = mockClient.callTool.mock.calls[0][2] as RequestOptions;
    expect(requestOptions.resetTimeoutOnProgress).toBe(true);
    expect(requestOptions.onprogress).toBeInstanceOf(Function);
    expect(received).toEqual([0.4]);
  });
});

// info 回归:工具禁用检查与未连接校验不受影响
describe('回归: callTool 守卫逻辑', () => {
  // info 测试用例 1: 禁用工具直接返回错误,不调用 client.callTool
  it('禁用工具直接返回错误响应,不发起调用', async () => {
    const mockClient = makeMockClient();
    injectManagedServer('srv-disable-1', {
      client: mockClient,
      disabledTools: ['forbidden'],
    });

    const result = await McpClientRuntime.callTool('srv-disable-1', 'forbidden', {});

    expect(mockClient.callTool).not.toHaveBeenCalled();
    expect(result.isError).toBe(true);
    expect(result.content[0]).toMatchObject({
      type: 'text',
      text: expect.stringContaining('forbidden'),
    });
  });

  // info 测试用例 2: server 未连接时抛错
  it('server 未连接时抛出错误', async () => {
    injectManagedServer('srv-noclient-1', { client: null });

    await expect(
      McpClientRuntime.callTool('srv-noclient-1', 'task', {}),
    ).rejects.toThrow('未连接');
  });

  // info 测试用例 3: 调用结束后 activeToolCalls 清理(callId 可复用)
  it('调用结束后 activeToolCalls 中对应 callId 被清理', async () => {
    const mockClient = makeMockClient();
    injectManagedServer('srv-cleanup-1', { client: mockClient });

    await McpClientRuntime.callTool('srv-cleanup-1', 'task', {}, 'call-cleanup');

    const internals = getInternals();
    expect(internals.activeToolCalls.has('call-cleanup')).toBe(false);
  });
});

// info McpCallToolResponse 类型完整性(编译时保证 + 运行时校验)
describe('McpCallToolResponse 类型完整性', () => {
  // info 测试用例 1: 完整响应字段齐全
  it('完整响应包含 content / structuredContent / isError 三个字段', async () => {
    const structured = { summary: 'done' };
    const mockClient = makeMockClient({
      content: [{ type: 'text', text: 'result' }],
      structuredContent: structured,
      isError: false,
    });
    injectManagedServer('srv-type-1', { client: mockClient });

    const result: McpCallToolResponse = await McpClientRuntime.callTool('srv-type-1', 'task', {});

    expect(result).toHaveProperty('content');
    expect(result).toHaveProperty('structuredContent');
    expect(result).toHaveProperty('isError');
    expect(result.content).toHaveLength(1);
    expect(result.structuredContent).toEqual(structured);
    expect(result.isError).toBe(false);
  });
});
