/**
 * @jest-environment node
 */
// info McpClientRuntime 工具缓存与热更新机制单元测试
// info 覆盖:writeToolsCache 变更检测 / onToolsCacheUpdated 事件 / listToolsFromCache / warmToolsCache 去重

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
import type { McpTool } from '../types';

// info 访问 McpClientRuntime 内部状态的类型桥接(运行时访问私有属性用于测试)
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
  }>;
  warmRefreshInFlight: Map<string, Promise<void>>;
  connect: (serverId: string) => Promise<unknown>;
}

// info 获取内部状态
function getInternals(): McpClientRuntimeInternals {
  return McpClientRuntime as unknown as McpClientRuntimeInternals;
}

// info 在 servers Map 中手动注入一个 managed server 条目(绕过连接流程)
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

// info 构造测试用 McpTool
function makeTool(name: string, serverId = 'srv-1'): McpTool {
  return {
    name,
    description: `test tool ${name}`,
    inputSchema: { type: 'object' },
    serverId,
    serverName: `test-${serverId}`,
  };
}

// info AC-01: writeToolsCache 变更检测与事件触发
describe('writeToolsCache 变更检测', () => {
  // info 测试用例 1: 内容变更时触发 onToolsCacheUpdated 事件
  it('工具列表变更时触发 onToolsCacheUpdated 事件', () => {
    injectManagedServer('srv-event-1', []);
    const fired: string[] = [];
    const unsubscribe = McpClientRuntime.onToolsCacheUpdated((serverId) => {
      fired.push(serverId);
    });

    McpClientRuntime.writeToolsCache('srv-event-1', [makeTool('tool-a')]);

    expect(fired).toEqual(['srv-event-1']);
    unsubscribe();

    // info 清理内部状态
    getInternals().servers.delete('srv-event-1');
  });

  // info 测试用例 2: 内容未变更时不触发事件
  it('工具列表未变更时不触发 onToolsCacheUpdated 事件', () => {
    const initialTools = [makeTool('tool-x')];
    injectManagedServer('srv-event-2', initialTools);
    const fired: string[] = [];
    const unsubscribe = McpClientRuntime.onToolsCacheUpdated((serverId) => {
      fired.push(serverId);
    });

    // info 写入相同内容(JSON 序列化相同)
    McpClientRuntime.writeToolsCache('srv-event-2', [makeTool('tool-x')]);

    expect(fired).toEqual([]);
    unsubscribe();

    getInternals().servers.delete('srv-event-2');
  });

  // info 测试用例 3: managed server 不存在时静默返回
  it('managed server 不存在时 writeToolsCache 静默返回', () => {
    const fired: string[] = [];
    const unsubscribe = McpClientRuntime.onToolsCacheUpdated((serverId) => {
      fired.push(serverId);
    });

    McpClientRuntime.writeToolsCache('non-existent-srv', [makeTool('tool-z')]);

    expect(fired).toEqual([]);
    unsubscribe();
  });
});

// info AC-02: onToolsCacheUpdated 订阅与取消订阅
describe('onToolsCacheUpdated 订阅管理', () => {
  // info 测试用例 1: 取消订阅后不再接收事件
  it('取消订阅后不再接收事件', () => {
    injectManagedServer('srv-sub-1', []);
    const fired: string[] = [];
    const unsubscribe = McpClientRuntime.onToolsCacheUpdated((serverId) => {
      fired.push(serverId);
    });

    // info 第一次写入触发事件
    McpClientRuntime.writeToolsCache('srv-sub-1', [makeTool('t1')]);
    expect(fired).toHaveLength(1);

    // info 取消订阅
    unsubscribe();

    // info 第二次写入不触发事件
    McpClientRuntime.writeToolsCache('srv-sub-1', [makeTool('t2')]);
    expect(fired).toHaveLength(1);

    getInternals().servers.delete('srv-sub-1');
  });

  // info 测试用例 2: 多个监听器同时接收事件
  it('多个监听器同时接收事件', () => {
    injectManagedServer('srv-sub-2', []);
    let count1 = 0;
    let count2 = 0;
    const unsub1 = McpClientRuntime.onToolsCacheUpdated(() => { count1++; });
    const unsub2 = McpClientRuntime.onToolsCacheUpdated(() => { count2++; });

    McpClientRuntime.writeToolsCache('srv-sub-2', [makeTool('multi')]);

    expect(count1).toBe(1);
    expect(count2).toBe(1);

    unsub1();
    unsub2();
    getInternals().servers.delete('srv-sub-2');
  });
});

// info AC-03: listToolsFromCache 缓存读取
describe('listToolsFromCache 缓存读取', () => {
  // info 测试用例 1: 返回已缓存的工具列表
  it('返回已缓存的工具列表', () => {
    const cached = [makeTool('cached-1'), makeTool('cached-2')];
    injectManagedServer('srv-list-1', cached);

    const result = McpClientRuntime.listToolsFromCache('srv-list-1');

    expect(result).toHaveLength(2);
    expect(result[0].name).toBe('cached-1');
    expect(result[1].name).toBe('cached-2');

    getInternals().servers.delete('srv-list-1');
  });

  // info 测试用例 2: server 不存在时返回空数组
  it('server 不存在时返回空数组', () => {
    const result = McpClientRuntime.listToolsFromCache('non-existent');

    expect(result).toEqual([]);
  });
});

// info AC-04: warmToolsCache 去重
describe('warmToolsCache 去重', () => {
  // info 测试用例 1: 已有缓存数据时直接返回不触发连接
  it('已有缓存数据时直接返回', async () => {
    injectManagedServer('srv-warm-1', [makeTool('warm-tool')]);
    const internals = getInternals();
    const connectSpy = jest.spyOn(internals, 'connect').mockResolvedValue({ serverId: 'srv-warm-1', status: 'connected' });

    await McpClientRuntime.warmToolsCache('srv-warm-1');

    // info 已有数据,不应调用 connect
    expect(connectSpy).not.toHaveBeenCalled();
    connectSpy.mockRestore();

    getInternals().servers.delete('srv-warm-1');
  });

  // info 测试用例 2: 并发预热同一 server 只执行一次连接
  it('并发预热同一 server 只执行一次连接', async () => {
    injectManagedServer('srv-warm-2', []);
    const internals = getInternals();
    // info mock connect 返回成功,但不设置 tools(模拟连接成功但工具列表为空)
    const connectSpy = jest.spyOn(internals, 'connect').mockImplementation(async (serverId) => {
      // info 模拟连接耗时
      await new Promise((resolve) => setTimeout(resolve, 10));
      return { serverId, status: 'connected' };
    });

    // info 并发调用两次 warmToolsCache
    const promise1 = McpClientRuntime.warmToolsCache('srv-warm-2', 5000);
    const promise2 = McpClientRuntime.warmToolsCache('srv-warm-2', 5000);

    await Promise.all([promise1, promise2]);

    // info connect 只应被调用一次(去重)
    expect(connectSpy).toHaveBeenCalledTimes(1);
    connectSpy.mockRestore();

    getInternals().servers.delete('srv-warm-2');
    getInternals().warmRefreshInFlight.clear();
  });
});
