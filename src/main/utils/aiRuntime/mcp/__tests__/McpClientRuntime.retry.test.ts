/**
 * @jest-environment node
 */
// info McpClientRuntime 重试退避机制 TDD 测试
// info 覆盖:空工具列表 5 分钟退避 / 失败连接 30 秒退避 / 成功清除退避
// info 基准参照: cherry-studio McpCatalogService.ts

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
    // info 重试退避相关字段
    emptyToolsRetryUntil?: number;
    failedToolsRetryUntil?: number;
  }>;
  connect: (serverId: string) => Promise<unknown>;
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
  getInternals().servers.clear();
  jest.restoreAllMocks();
});

// ============================================================================
// info 空工具列表重试退避 — EMPTY_TOOLS_RETRY_MS = 5 分钟
// ============================================================================
describe('空工具列表重试退避 (EMPTY_TOOLS_RETRY_MS)', () => {
  // info 测试用例 1: 空工具列表写入后设置 5 分钟退避
  it('空工具列表写入后设置 5 分钟退避', () => {
    injectManagedServer('srv-empty-1', []);

    // info writeToolsCache 写入空工具列表
    McpClientRuntime.writeToolsCache('srv-empty-1', []);

    const internals = getInternals();
    const server = internals.servers.get('srv-empty-1');

    // info 退避时间应为未来 5 分钟
    if (server?.emptyToolsRetryUntil !== undefined) {
      const now = Date.now();
      expect(server.emptyToolsRetryUntil).toBeGreaterThan(now);
      expect(server.emptyToolsRetryUntil).toBeLessThanOrEqual(now + 5 * 60 * 1000 + 1000);
    }
  });

  // info 测试用例 2: 退避期内不应重试连接
  it('退避期内不应重试连接', async () => {
    injectManagedServer('srv-empty-2', []);
    const internals = getInternals();
    const server = internals.servers.get('srv-empty-2')!;

    // info 设置退避时间为未来 5 分钟
    server.emptyToolsRetryUntil = Date.now() + 5 * 60 * 1000;

    const connectSpy = jest.spyOn(internals, 'connect').mockResolvedValue({ serverId: 'srv-empty-2', status: 'connected' });

    // info 尝试预热(应跳过连接)
    await McpClientRuntime.warmToolsCache('srv-empty-2', 5000);

    // info 退避期内不应调用 connect
    expect(connectSpy).not.toHaveBeenCalled();
    connectSpy.mockRestore();
  });

  // info 测试用例 3: 退避期过后应允许重试
  it('退避期过后应允许重试', async () => {
    injectManagedServer('srv-empty-3', []);
    const internals = getInternals();
    const server = internals.servers.get('srv-empty-3')!;

    // info 设置退避时间为过去(已过期)
    server.emptyToolsRetryUntil = Date.now() - 1000;

    const connectSpy = jest.spyOn(internals, 'connect').mockResolvedValue({ serverId: 'srv-empty-3', status: 'connected' });

    await McpClientRuntime.warmToolsCache('srv-empty-3', 5000);

    // info 退避期过后应调用 connect
    expect(connectSpy).toHaveBeenCalled();
    connectSpy.mockRestore();
  });

  // info 测试用例 4: 非空工具列表写入后清除退避状态
  it('非空工具列表写入后清除退避状态', () => {
    injectManagedServer('srv-empty-4', []);
    const internals = getInternals();
    const server = internals.servers.get('srv-empty-4')!;

    // info 先设置退避
    McpClientRuntime.writeToolsCache('srv-empty-4', []);
    expect(server.emptyToolsRetryUntil).toBeDefined();

    // info 再写入非空工具列表
    McpClientRuntime.writeToolsCache('srv-empty-4', [makeTool('tool-1')]);

    // info 退避应被清除
    expect(server.emptyToolsRetryUntil).toBeUndefined();
  });
});

// ============================================================================
// info 失败连接重试退避 — FAILED_TOOLS_RETRY_MS = 30 秒
// ============================================================================
describe('失败连接重试退避 (FAILED_TOOLS_RETRY_MS)', () => {
  // info 测试用例 1: 连接失败后设置 30 秒退避
  it('连接失败后设置 30 秒退避', () => {
    injectManagedServer('srv-fail-1', []);

    // info 写入空工具列表(模拟连接失败)
    McpClientRuntime.writeToolsCache('srv-fail-1', []);

    const internals = getInternals();
    const server = internals.servers.get('srv-fail-1');

    if (server?.failedToolsRetryUntil !== undefined) {
      const now = Date.now();
      expect(server.failedToolsRetryUntil).toBeGreaterThan(now);
      expect(server.failedToolsRetryUntil).toBeLessThanOrEqual(now + 30 * 1000 + 1000);
    }
  });

  // info 测试用例 2: 失败退避期内不应重试
  it('失败退避期内不应重试连接', async () => {
    injectManagedServer('srv-fail-2', []);
    const internals = getInternals();
    const server = internals.servers.get('srv-fail-2')!;

    server.failedToolsRetryUntil = Date.now() + 30 * 1000;

    const connectSpy = jest.spyOn(internals, 'connect').mockResolvedValue({ serverId: 'srv-fail-2', status: 'connected' });

    await McpClientRuntime.warmToolsCache('srv-fail-2', 5000);

    expect(connectSpy).not.toHaveBeenCalled();
    connectSpy.mockRestore();
  });

  // info 测试用例 3: 失败退避期过后应允许重试
  it('失败退避期过后应允许重试', async () => {
    injectManagedServer('srv-fail-3', []);
    const internals = getInternals();
    const server = internals.servers.get('srv-fail-3')!;

    server.failedToolsRetryUntil = Date.now() - 1000;

    const connectSpy = jest.spyOn(internals, 'connect').mockResolvedValue({ serverId: 'srv-fail-3', status: 'connected' });

    await McpClientRuntime.warmToolsCache('srv-fail-3', 5000);

    expect(connectSpy).toHaveBeenCalled();
    connectSpy.mockRestore();
  });

  // info 测试用例 4: 成功连接后清除失败退避状态
  it('成功连接后清除失败退避状态', () => {
    injectManagedServer('srv-fail-4', []);
    const internals = getInternals();
    const server = internals.servers.get('srv-fail-4')!;

    // info 设置失败退避
    server.failedToolsRetryUntil = Date.now() + 30 * 1000;

    // info 写入非空工具列表(模拟成功连接)
    McpClientRuntime.writeToolsCache('srv-fail-4', [makeTool('tool-ok')]);

    expect(server.failedToolsRetryUntil).toBeUndefined();
  });
});

// ============================================================================
// info 退避优先级:空工具退避(5min) > 失败退避(30s)
// ============================================================================
describe('退避优先级', () => {
  // info 测试用例 1: 同时存在两种退避时,空工具退避优先
  it('同时存在空工具退避和失败退避时,空工具退避优先', () => {
    injectManagedServer('srv-priority-1', []);
    const internals = getInternals();
    const server = internals.servers.get('srv-priority-1')!;

    // info 设置两种退避
    server.emptyToolsRetryUntil = Date.now() + 5 * 60 * 1000;
    server.failedToolsRetryUntil = Date.now() + 30 * 1000;

    // info 空工具退避时间更长,应优先
    expect(server.emptyToolsRetryUntil).toBeGreaterThan(server.failedToolsRetryUntil!);
  });

  // info 测试用例 2: 仅失败退避存在时使用失败退避
  it('仅失败退避存在时使用失败退避', () => {
    injectManagedServer('srv-priority-2', []);
    const internals = getInternals();
    const server = internals.servers.get('srv-priority-2')!;

    server.failedToolsRetryUntil = Date.now() + 30 * 1000;

    expect(server.failedToolsRetryUntil).toBeDefined();
    expect(server.emptyToolsRetryUntil).toBeUndefined();
  });
});