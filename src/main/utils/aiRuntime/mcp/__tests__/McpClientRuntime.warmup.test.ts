/**
 * @jest-environment node
 */
// info McpClientRuntime 批量并发预热 TDD 测试
// info 覆盖: 批量预热 / 并发限制 / 失败隔离 / 已预热跳过 / 超时处理 / 空列表 / 混合状态
// info 基准参照: cherry-studio McpCatalogService.prewarmActiveServerTools

// info mock logger 避免 Electron 依赖链加载失败
jest.mock('../../../logger', () => ({
  aiLogger: {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
  },
}));

// info mock ServerLogBuffer
jest.mock('../ServerLogBuffer', () => ({
  mcpServerLogBuffer: {
    append: jest.fn(),
    get: jest.fn().mockReturnValue([]),
    clearAll: jest.fn(),
  },
}));

// info mock McpServerStore
jest.mock('../../../nodeServer/store/ai/mcp', () => ({
  McpServerStore: {
    getById: jest.fn().mockResolvedValue(null),
    getAll: jest.fn().mockResolvedValue([]),
    updateConfig: jest.fn().mockResolvedValue(undefined),
  },
}));

// info mock transport
jest.mock('../transport/index', () => ({
  createTransport: jest.fn().mockRejectedValue(new Error('test-mock')),
}));

import { McpClientRuntime } from '../McpClientRuntime';
import type { McpTool } from '../types';

// info 访问内部状态的类型桥接
interface McpClientRuntimeInternals {
  servers: Map<string, {
    config: { id: string; name: string; isBuiltin?: boolean; isTrusted?: boolean; transport?: string; timeout?: number };
    client: unknown;
    status: string;
    tools: McpTool[];
    reconnectAttempts: number;
    reconnectTimer: ReturnType<typeof setTimeout> | null;
    healthCheckTimer: ReturnType<typeof setInterval> | null;
    resources: unknown[];
    prompts: unknown[];
    lastError: string | null;
    version: string | null;
    emptyToolsRetryUntil?: number;
    failedToolsRetryUntil?: number;
  }>;
  warmRefreshInFlight: Map<string, Promise<void>>;
  connect: (serverId: string) => Promise<unknown>;
  prewarmBatch: (serverIds: string[], concurrency?: number, timeoutMs?: number) => Promise<void>;
}

function getInternals(): McpClientRuntimeInternals {
  return McpClientRuntime as unknown as McpClientRuntimeInternals;
}

function injectManagedServer(serverId: string, tools: McpTool[] = []): void {
  const internals = getInternals();
  internals.servers.set(serverId, {
    config: { id: serverId, name: `test-${serverId}`, isBuiltin: false, isTrusted: true, transport: 'stdio' },
    client: null,
    status: 'connected',
    tools,
    reconnectAttempts: 0,
    reconnectTimer: null,
    healthCheckTimer: null,
    resources: [],
    prompts: [],
    lastError: null,
    version: null,
  });
}

function makeTool(name: string, serverId = 'srv-1'): McpTool {
  return {
    name,
    description: `test tool ${name}`,
    inputSchema: { type: 'object' },
    serverId,
    serverName: `test-${serverId}`,
  };
}

afterEach(() => {
  const internals = getInternals();
  internals.servers.clear();
  internals.warmRefreshInFlight.clear();
  jest.restoreAllMocks();
});

// ============================================================================
// info 批量预热: 处理多个 server
// ============================================================================
describe('批量预热 (prewarmBatch)', () => {
  // info 测试用例 1: 批量预热处理多个 server
  it('批量预热处理多个 server', async () => {
    const serverIds = ['srv-1', 'srv-2', 'srv-3'];
    const connectCalls: string[] = [];
    const internals = getInternals();

    // info 注入空缓存 server
    serverIds.forEach((id) => injectManagedServer(id, []));

    // info mock connect 记录调用
    const connectSpy = jest.spyOn(internals, 'connect').mockImplementation(async (serverId) => {
      connectCalls.push(serverId as string);
      // info 模拟连接成功并写入工具
      McpClientRuntime.writeToolsCache(serverId as string, [makeTool(`tool-${serverId}`)]);
      return { serverId: serverId as string, status: 'connected' };
    });

    await internals.prewarmBatch(serverIds, 3);

    // info 所有 server 都应被预热
    expect(connectCalls).toHaveLength(3);
    expect(connectCalls).toContain('srv-1');
    expect(connectCalls).toContain('srv-2');
    expect(connectCalls).toContain('srv-3');

    connectSpy.mockRestore();
  });

  // info 测试用例 2: 并发限制(max 3)
  it('并发限制为指定数量', async () => {
    const serverIds = ['srv-1', 'srv-2', 'srv-3', 'srv-4', 'srv-5', 'srv-6'];
    const internals = getInternals();

    // info 注入空缓存 server
    serverIds.forEach((id) => injectManagedServer(id, []));

    let concurrentCount = 0;
    let maxConcurrent = 0;

    const connectSpy = jest.spyOn(internals, 'connect').mockImplementation(async (serverId) => {
      concurrentCount++;
      maxConcurrent = Math.max(maxConcurrent, concurrentCount);
      // info 模拟连接耗时
      await new Promise((resolve) => setTimeout(resolve, 20));
      McpClientRuntime.writeToolsCache(serverId as string, [makeTool(`tool-${serverId}`)]);
      concurrentCount--;
      return { serverId: serverId as string, status: 'connected' };
    });

    // info 并发限制为 3
    await internals.prewarmBatch(serverIds, 3);

    // info 最大并发数不应超过 3
    expect(maxConcurrent).toBeLessThanOrEqual(3);
    // info 6 个 server 都应有 connect 调用
    expect(connectSpy).toHaveBeenCalledTimes(6);

    connectSpy.mockRestore();
  });

  // info 测试用例 3: 失败的 server 不阻塞其他 server
  it('失败的 server 不阻塞其他 server', async () => {
    const internals = getInternals();
    const serverIds = ['srv-ok', 'srv-fail', 'srv-ok-2'];

    // info 注入空缓存 server
    serverIds.forEach((id) => injectManagedServer(id, []));

    const connectCalls: string[] = [];
    const connectSpy = jest.spyOn(internals, 'connect').mockImplementation(async (serverId) => {
      connectCalls.push(serverId as string);
      if (serverId === 'srv-fail') {
        throw new Error('模拟连接失败');
      }
      McpClientRuntime.writeToolsCache(serverId as string, [makeTool(`tool-${serverId}`)]);
      return { serverId: serverId as string, status: 'connected' };
    });

    await internals.prewarmBatch(serverIds, 2);

    // info 所有 server 都应被尝试连接
    expect(connectCalls).toHaveLength(3);
    expect(connectCalls).toContain('srv-ok');
    expect(connectCalls).toContain('srv-fail');
    expect(connectCalls).toContain('srv-ok-2');

    connectSpy.mockRestore();
  });

  // info 测试用例 4: 已有缓存的 server 跳过预热
  it('已有缓存的 server 跳过预热', async () => {
    const internals = getInternals();

    // info srv-cached 已有缓存工具
    injectManagedServer('srv-cached', [makeTool('cached-tool')]);
    // info srv-empty 无缓存
    injectManagedServer('srv-empty', []);

    const connectCalls: string[] = [];
    const connectSpy = jest.spyOn(internals, 'connect').mockImplementation(async (serverId) => {
      connectCalls.push(serverId as string);
      McpClientRuntime.writeToolsCache(serverId as string, [makeTool(`tool-${serverId}`)]);
      return { serverId: serverId as string, status: 'connected' };
    });

    await internals.prewarmBatch(['srv-cached', 'srv-empty'], 3);

    // info 已缓存的 server 不应调用 connect
    expect(connectCalls).not.toContain('srv-cached');
    // info 空缓存的 server 应调用 connect
    expect(connectCalls).toContain('srv-empty');

    connectSpy.mockRestore();
  });

  // info 测试用例 5: 每个 server 有独立超时
  it('每个 server 有独立超时', async () => {
    const internals = getInternals();
    injectManagedServer('srv-timeout', []);

    const connectSpy = jest.spyOn(internals, 'connect').mockImplementation(async () => {
      // info 模拟超长连接
      await new Promise((resolve) => setTimeout(resolve, 5000));
      return { serverId: 'srv-timeout', status: 'connected' };
    });

    // info 超时 100ms
    const startTime = Date.now();
    await internals.prewarmBatch(['srv-timeout'], 1, 100);
    const elapsed = Date.now() - startTime;

    // info 应在超时后返回(允许一定误差)
    expect(elapsed).toBeLessThan(500);
    // info connect 应被调用(超时前已触发)
    expect(connectSpy).toHaveBeenCalled();

    connectSpy.mockRestore();
  });

  // info 测试用例 6: 空 server 列表处理
  it('空 server 列表处理', async () => {
    const internals = getInternals();
    const connectSpy = jest.spyOn(internals, 'connect').mockResolvedValue({ serverId: 'none', status: 'connected' });

    // info 空列表不应出错
    await expect(internals.prewarmBatch([], 3)).resolves.toBeUndefined();

    // info 不应调用 connect
    expect(connectSpy).not.toHaveBeenCalled();

    connectSpy.mockRestore();
  });

  // info 测试用例 7: 混合已预热和未预热 server
  it('混合已预热和未预热 server', async () => {
    const internals = getInternals();

    // info 已预热
    injectManagedServer('srv-cached', [makeTool('t1')]);
    // info 未预热
    injectManagedServer('srv-empty-1', []);
    injectManagedServer('srv-empty-2', []);

    const connectCalls: string[] = [];
    const connectSpy = jest.spyOn(internals, 'connect').mockImplementation(async (serverId) => {
      connectCalls.push(serverId as string);
      McpClientRuntime.writeToolsCache(serverId as string, [makeTool(`tool-${serverId}`)]);
      return { serverId: serverId as string, status: 'connected' };
    });

    await internals.prewarmBatch(['srv-cached', 'srv-empty-1', 'srv-empty-2'], 3);

    // info 已缓存的跳过
    expect(connectCalls).not.toContain('srv-cached');
    // info 未缓存的应预热
    expect(connectCalls).toContain('srv-empty-1');
    expect(connectCalls).toContain('srv-empty-2');

    connectSpy.mockRestore();
  });

  // info 测试用例 8: 默认并发数为 3
  it('默认并发数为 3', async () => {
    const serverIds = ['srv-1', 'srv-2', 'srv-3', 'srv-4', 'srv-5', 'srv-6'];
    const internals = getInternals();
    serverIds.forEach((id) => injectManagedServer(id, []));

    let concurrentCount = 0;
    let maxConcurrent = 0;

    const connectSpy = jest.spyOn(internals, 'connect').mockImplementation(async (serverId) => {
      concurrentCount++;
      maxConcurrent = Math.max(maxConcurrent, concurrentCount);
      await new Promise((resolve) => setTimeout(resolve, 20));
      McpClientRuntime.writeToolsCache(serverId as string, [makeTool(`tool-${serverId}`)]);
      concurrentCount--;
      return { serverId: serverId as string, status: 'connected' };
    });

    // info 不传 concurrency 参数,应使用默认值 3
    await internals.prewarmBatch(serverIds);

    expect(maxConcurrent).toBeLessThanOrEqual(3);
    expect(connectSpy).toHaveBeenCalledTimes(6);

    connectSpy.mockRestore();
  });
});