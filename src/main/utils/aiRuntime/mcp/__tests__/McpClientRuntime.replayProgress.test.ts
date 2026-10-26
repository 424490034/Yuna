/**
 * @jest-environment node
 */
// info McpClientRuntime 防重放与进度节流集成测试
// info 覆盖：副作用工具超时/连接中断不自动重发（防重放文案）、只读工具保留可重试文案、
// info 调用方取消不触发防重放、401 重鉴权零回归、进度 IPC 广播节流（窗口合并/末帧必达/结束冲刷）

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
    saveToolsCacheRaw: jest.fn().mockResolvedValue(undefined),
    getToolsCacheRaw: jest.fn().mockResolvedValue(null),
  },
}));

// info mock transport 创建函数,避免真实网络连接
jest.mock('../transport/index', () => ({
  createTransport: jest.fn().mockRejectedValue(new Error('test-mock')),
}));

import os from 'node:os';
import { join } from 'node:path';

import { McpClientRuntime } from '../McpClientRuntime';
import type { McpCallToolResponse, McpTool, McpToolAnnotations } from '../types';

// info mock client 类型(运行时只需 callTool/close 方法)
interface MockClient {
  callTool: jest.Mock;
  close: jest.Mock;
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
      baseUrl?: string;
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
  progressThrottleStates: Map<string, { lastSentAt: number; pending: unknown }>;
  connect: (serverId: string) => Promise<unknown>;
  broadcastToolCallProgress: (payload: unknown) => Promise<void>;
}

// info 获取内部状态
function getInternals(): McpClientRuntimeInternals {
  return McpClientRuntime as unknown as McpClientRuntimeInternals;
}

// info 注入托管 server 条目(绕过连接流程)；tools 缺省注入无注解的副作用工具
function injectManagedServer(
  serverId: string,
  options: {
    client?: MockClient | null;
    tools?: McpTool[];
    transport?: 'stdio' | 'sse';
    baseUrl?: string;
  } = {},
): void {
  const internals = getInternals();
  internals.servers.set(serverId, {
    config: {
      id: serverId,
      name: `test-${serverId}`,
      isBuiltin: false,
      isTrusted: true,
      transport: options.transport ?? 'stdio',
      baseUrl: options.baseUrl,
      disabledTools: [],
    },
    client: options.client ?? null,
    status: 'connected',
    tools: options.tools ?? [makeTool('task', serverId)],
    reconnectAttempts: 0,
    reconnectTimer: null,
    healthCheckTimer: null,
    resources: [],
    prompts: [],
    lastError: null,
    version: null,
  });
}

// info 构造工具描述（可携带注解）
function makeTool(name: string, serverId: string, annotations?: McpToolAnnotations): McpTool {
  return {
    name,
    description: `test tool ${name}`,
    inputSchema: { type: 'object' },
    ...(annotations ? { annotations } : {}),
    serverId,
    serverName: `test-${serverId}`,
  };
}

// info 构造恒定失败的 mock client
function makeFailingClient(error: Error): MockClient {
  return {
    callTool: jest.fn().mockRejectedValue(error),
    close: jest.fn().mockResolvedValue(undefined),
  };
}

// info 构造按序触发进度帧后成功的 mock client
function makeProgressClient(
  sequence: Array<{ progress: number; total?: number; message?: string }>,
): MockClient {
  return {
    callTool: jest.fn().mockImplementation(
      (_req: unknown, _schema: unknown, opts?: { onprogress?: (p: unknown) => void }) => {
        for (const item of sequence) {
          opts?.onprogress?.({
            progress: item.progress,
            ...(item.total !== undefined ? { total: item.total } : {}),
            ...(item.message !== undefined ? { message: item.message } : {}),
          });
        }
        return Promise.resolve({
          content: [{ type: 'text', text: 'ok' }],
          isError: false,
        });
      },
    ),
    close: jest.fn().mockResolvedValue(undefined),
  };
}

// info spy 私有广播方法(避免动态 import electron)
function spyBroadcast(): jest.Mock {
  const internals = getInternals();
  const broadcastSpy = jest
    .spyOn(internals, 'broadcastToolCallProgress')
    .mockResolvedValue(undefined);
  return broadcastSpy as unknown as jest.Mock;
}

// info 提取广播调用收到的 progress 序列
function broadcastProgressValues(spy: jest.Mock): number[] {
  return spy.mock.calls.map((call) => (call[0] as { progress: number }).progress);
}

// info 每个测试后清理内部状态,避免单例状态泄漏
afterEach(() => {
  const internals = getInternals();
  internals.servers.clear();
  internals.activeToolCalls.clear();
  internals.progressThrottleStates.clear();
  jest.restoreAllMocks();
});

// info 超时类错误样本（SDK 文案形状）
const TIMEOUT_ERROR = new Error('MCP error -32001: Timeout exceeded when calling tool');
// info 连接中断类错误样本（transport 断开时 SDK 拒绝在途请求的文案形状）
const CONNECTION_LOST_ERROR = new Error('MCP error -32001: Connection closed');

// ============================================================================
// info 防重放：副作用工具不自动重发，只读工具允许重试
// ============================================================================
describe('防重放：副作用工具超时不自动重发', () => {
  it('副作用工具（无注解）超时返回「请求可能已执行」错误', async () => {
    const mockClient = makeFailingClient(TIMEOUT_ERROR);
    injectManagedServer('srv-replay-1', { client: mockClient });

    await expect(
      McpClientRuntime.callTool('srv-replay-1', 'task', {}),
    ).rejects.toThrow(/可能已执行/);
    // info 未自动重发（仅一次请求）
    expect(mockClient.callTool).toHaveBeenCalledTimes(1);
  });

  it('副作用工具超时错误文案不含旧的纯超时措辞（明确防重放语义）', async () => {
    injectManagedServer('srv-replay-2', { client: makeFailingClient(TIMEOUT_ERROR) });

    await expect(
      McpClientRuntime.callTool('srv-replay-2', 'task', {}),
    ).rejects.toThrow(/不自动重发/);
  });

  it('副作用工具连接中断同样防重放', async () => {
    injectManagedServer('srv-replay-3', { client: makeFailingClient(CONNECTION_LOST_ERROR) });

    await expect(
      McpClientRuntime.callTool('srv-replay-3', 'task', {}),
    ).rejects.toThrow(/可能已执行/);
  });

  it('只读工具（annotations.readOnlyHint=true）超时保留既有可重试超时文案', async () => {
    injectManagedServer('srv-replay-4', {
      client: makeFailingClient(TIMEOUT_ERROR),
      tools: [makeTool('task', 'srv-replay-4', { readOnlyHint: true })],
    });

    await expect(
      McpClientRuntime.callTool('srv-replay-4', 'task', {}),
    ).rejects.toThrow(/执行超时（上限/);
    await expect(
      McpClientRuntime.callTool('srv-replay-4', 'task', {}).catch((e: Error) => Promise.reject(e)),
    ).rejects.not.toThrow(/可能已执行/);
  });

  it('调用方主动取消不触发防重放（保留取消文案）', async () => {
    injectManagedServer('srv-replay-5', {
      client: makeFailingClient(new Error('The operation was aborted')),
    });

    await expect(
      McpClientRuntime.callTool('srv-replay-5', 'task', {}),
    ).rejects.toThrow(/已被取消/);
  });

  it('正常单次请求零影响（不注入防重放痕迹）', async () => {
    const mockClient: MockClient = {
      callTool: jest.fn().mockResolvedValue({
        content: [{ type: 'text', text: 'done' }],
        isError: false,
      }),
      close: jest.fn().mockResolvedValue(undefined),
    };
    injectManagedServer('srv-replay-6', { client: mockClient });

    const result: McpCallToolResponse = await McpClientRuntime.callTool('srv-replay-6', 'task', {});

    expect(result.isError).toBe(false);
    expect(mockClient.callTool).toHaveBeenCalledTimes(1);
  });

  it('401 重鉴权既有行为零回归（副作用工具仍刷新凭据后重试一次）', async () => {
    const mockClient: MockClient = {
      callTool: jest
        .fn()
        .mockRejectedValueOnce(new Error('HTTP 401 Unauthorized'))
        .mockResolvedValueOnce({
          content: [{ type: 'text', text: 'after-refresh' }],
          isError: false,
        }),
      close: jest.fn().mockResolvedValue(undefined),
    };
    injectManagedServer('srv-replay-7', { client: mockClient, transport: 'sse' });

    // info 重连走 connect 公共入口：spy 后恢复同一 client 与连接态（模拟重连成功）
    const internals = getInternals();
    const connectSpy = jest
      .spyOn(internals, 'connect')
      .mockImplementation(async (serverId: string) => {
        const managed = internals.servers.get(serverId);
        if (managed) {
          managed.client = mockClient;
          managed.status = 'connected';
        }
        return { serverId, status: 'connected' };
      });

    const result = await McpClientRuntime.callTool('srv-replay-7', 'task', {});

    expect(result.content).toEqual([{ type: 'text', text: 'after-refresh' }]);
    expect(mockClient.callTool).toHaveBeenCalledTimes(2);
    connectSpy.mockRestore();
  });
});

// ============================================================================
// info 进度节流：窗口合并、末帧必达、调用结束冲刷
// ============================================================================
describe('进度 IPC 广播节流', () => {
  it('窗口内多帧合并：首帧立即广播，窗口内帧冲刷为最新一帧', async () => {
    const mockClient = makeProgressClient([
      { progress: 10, total: 100 },
      { progress: 30, total: 100 },
      { progress: 60, total: 100 },
      { progress: 90, total: 100 },
    ]);
    injectManagedServer('srv-throttle-1', { client: mockClient });
    const broadcastSpy = spyBroadcast();

    await McpClientRuntime.callTool('srv-throttle-1', 'longTask', {}, 'call-throttle-1', () => {});

    // info 首帧 + 调用结束冲刷的最新帧，窗口内中间帧不广播
    expect(broadcastSpy).toHaveBeenCalledTimes(2);
    expect(broadcastProgressValues(broadcastSpy)).toEqual([0.1, 0.9]);
  });

  it('末帧（progress 达到 total）必达且立即广播', async () => {
    const mockClient = makeProgressClient([
      { progress: 10, total: 100 },
      { progress: 100, total: 100 },
    ]);
    injectManagedServer('srv-throttle-2', { client: mockClient });
    const broadcastSpy = spyBroadcast();

    await McpClientRuntime.callTool('srv-throttle-2', 'longTask', {}, 'call-throttle-2', () => {});

    expect(broadcastSpy).toHaveBeenCalledTimes(2);
    expect(broadcastProgressValues(broadcastSpy)).toEqual([0.1, 1]);
  });

  it('超过节流窗口的帧立即广播', async () => {
    let nowMs = 1_000_000;
    const dateSpy = jest.spyOn(Date, 'now').mockImplementation(() => nowMs);
    const mockClient = makeProgressClient([
      { progress: 10, total: 100 },
      { progress: 50, total: 100 },
    ]);
    injectManagedServer('srv-throttle-3', { client: mockClient });
    const broadcastSpy = spyBroadcast();

    // info 第二帧推进时钟 250ms（>200ms 窗口）
    const call = McpClientRuntime.callTool('srv-throttle-3', 'longTask', {}, 'call-throttle-3', () => {});
    nowMs += 250;
    await call;

    expect(broadcastProgressValues(broadcastSpy)).toEqual([0.1, 0.5]);
    dateSpy.mockRestore();
  });

  it('调用方 onProgress 回调不受节流影响（逐帧可达）', async () => {
    const mockClient = makeProgressClient([
      { progress: 10, total: 100 },
      { progress: 30, total: 100 },
      { progress: 60, total: 100 },
    ]);
    injectManagedServer('srv-throttle-4', { client: mockClient });
    spyBroadcast();

    const received: number[] = [];
    await McpClientRuntime.callTool('srv-throttle-4', 'longTask', {}, 'call-throttle-4', (ratio) => {
      received.push(ratio);
    });

    expect(received).toEqual([0.1, 0.3, 0.6]);
  });

  it('进度消息经展示格式化后随载荷广播（home 缩写 + 计数可见）', async () => {
    // info 使用真实 home 目录构造消息路径（运行时以 os.homedir() 缩写）
    const homeDir = os.homedir();
    const mockClient = makeProgressClient([
      { progress: 1, total: 2, message: `reading ${join(homeDir, 'file')}` },
    ]);
    injectManagedServer('srv-throttle-5', { client: mockClient });
    const broadcastSpy = spyBroadcast();

    await McpClientRuntime.callTool('srv-throttle-5', 'longTask', {}, 'call-throttle-5', () => {});

    const payload = broadcastSpy.mock.calls[0][0] as {
      callId: string;
      progress: number;
      total: number;
      message: string;
    };
    expect(payload.message).toMatch(/~[/\\]file/);
    expect(payload.message).toContain('(1/2)');
    expect(payload.callId).toBe('call-throttle-5');
  });

  it('调用结束后节流状态清理（无残留条目）', async () => {
    const mockClient = makeProgressClient([{ progress: 10, total: 100 }]);
    injectManagedServer('srv-throttle-6', { client: mockClient });
    spyBroadcast();

    await McpClientRuntime.callTool('srv-throttle-6', 'longTask', {}, 'call-throttle-6', () => {});

    expect(getInternals().progressThrottleStates.size).toBe(0);
  });

  it('不同调用独立节流窗口（互不合并）', async () => {
    const clientA = makeProgressClient([{ progress: 10, total: 100 }]);
    const clientB = makeProgressClient([{ progress: 20, total: 100 }]);
    injectManagedServer('srv-throttle-7', { client: clientA });
    const internals = getInternals();
    const broadcastSpy = spyBroadcast();

    await McpClientRuntime.callTool('srv-throttle-7', 'longTask', {}, 'call-a', () => {});
    // info 换 client 模拟第二次调用
    const managed = internals.servers.get('srv-throttle-7');
    if (managed) managed.client = clientB;
    await McpClientRuntime.callTool('srv-throttle-7', 'longTask', {}, 'call-b', () => {});

    expect(broadcastProgressValues(broadcastSpy)).toEqual([0.1, 0.2]);
  });
});
