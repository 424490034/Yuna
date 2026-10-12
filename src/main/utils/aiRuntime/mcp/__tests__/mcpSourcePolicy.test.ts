/**
 * @jest-environment node
 */
// info P2-1: MCP 源级工具禁用策略单元测试
// info 覆盖 mcpSourcePolicy 共享模块 + McpClientRuntime.listToolsFromCache/callTool 的源级过滤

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
import {
  isMcpToolDisabledBySource,
  isMcpToolForcePromptBySource,
  resolveMcpSourceToolAccess,
  resolveIdeMcpToolExposure,
  filterEnabledTools,
  matchesMcpSourceToolRule,
  buildMcpWireToolId,
  buildMcpWireWildcard,
} from '../mcpSourcePolicy';
import type { McpTool, McpServerConfig } from '../types';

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
      disabledAutoApproveTools?: string[];
    };
    client: { callTool: jest.Mock } | null;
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
}

// info 获取内部状态
function getInternals(): McpClientRuntimeInternals {
  return McpClientRuntime as unknown as McpClientRuntimeInternals;
}

// info 在 servers Map 中手动注入一个 managed server 条目(绕过连接流程)
function injectManagedServer(
  serverId: string,
  options: {
    disabledTools?: string[];
    disabledAutoApproveTools?: string[];
    tools?: McpTool[];
    client?: { callTool: jest.Mock };
    name?: string;
  } = {},
): void {
  const internals = getInternals();
  const toolList: McpTool[] = options.tools ?? [
    {
      name: 'search',
      description: '搜索工具',
      inputSchema: {},
      serverId,
      serverName: options.name ?? `test-${serverId}`,
    },
    {
      name: 'fetch',
      description: '抓取工具',
      inputSchema: {},
      serverId,
      serverName: options.name ?? `test-${serverId}`,
    },
  ];
  internals.servers.set(serverId, {
    config: {
      id: serverId,
      name: options.name ?? `test-${serverId}`,
      isBuiltin: false,
      isTrusted: true,
      transport: 'stdio',
      disabledTools: options.disabledTools ?? [],
      disabledAutoApproveTools: options.disabledAutoApproveTools ?? [],
    },
    client: options.client ?? null,
    status: 'connected',
    tools: toolList,
    reconnectAttempts: 0,
    reconnectTimer: null,
    healthCheckTimer: null,
    resources: [],
    prompts: [],
    lastError: null,
    version: null,
  });
}

// info 每个测试后清理内部状态
afterEach(() => {
  const internals = getInternals();
  internals.servers.clear();
  internals.activeToolCalls.clear();
  jest.restoreAllMocks();
});

// info ============ mcpSourcePolicy 共享模块测试 ============

describe('P2-1: mcpSourcePolicy 共享模块', () => {
  // info 测试用例 1: 裸工具名匹配
  it('matchesMcpSourceToolRule 裸工具名匹配', () => {
    const server = { name: 'my-server' };
    const tool = { name: 'search' };
    expect(matchesMcpSourceToolRule('search', server, tool)).toBe(true);
  });

  // info 测试用例 2: 工具 ID 匹配
  it('matchesMcpSourceToolRule 工具 ID 匹配', () => {
    const server = { name: 'my-server' };
    const tool = { name: 'search', id: 'tool-id-123' };
    expect(matchesMcpSourceToolRule('tool-id-123', server, tool)).toBe(true);
  });

  // info 测试用例 3: 完整限定名匹配
  it('matchesMcpSourceToolRule 完整限定名匹配', () => {
    const server = { name: 'my-server' };
    const tool = { name: 'search' };
    const wireId = buildMcpWireToolId('my-server', 'search');
    expect(matchesMcpSourceToolRule(wireId, server, tool)).toBe(true);
  });

  // info 测试用例 4: 通配符匹配
  it('matchesMcpSourceToolRule 通配符匹配', () => {
    const server = { name: 'my-server' };
    const tool = { name: 'search' };
    const wildcard = buildMcpWireWildcard('my-server');
    expect(matchesMcpSourceToolRule(wildcard, server, tool)).toBe(true);
  });

  // info 测试用例 5: 不匹配时返回 false
  it('matchesMcpSourceToolRule 不匹配时返回 false', () => {
    const server = { name: 'my-server' };
    const tool = { name: 'search' };
    expect(matchesMcpSourceToolRule('other-tool', server, tool)).toBe(false);
  });

  // info 测试用例 6: isMcpToolDisabledBySource 裸名禁用
  it('isMcpToolDisabledBySource 裸名禁用返回 true', () => {
    const server = { name: 'srv', disabledTools: ['dangerous'] };
    expect(isMcpToolDisabledBySource(server, { name: 'dangerous' })).toBe(true);
    expect(isMcpToolDisabledBySource(server, { name: 'safe' })).toBe(false);
  });

  // info 测试用例 7: isMcpToolDisabledBySource 通配符禁用
  it('isMcpToolDisabledBySource 通配符禁用整个 server 的工具', () => {
    const server = { name: 'my-server', disabledTools: [buildMcpWireWildcard('my-server')] };
    expect(isMcpToolDisabledBySource(server, { name: 'any-tool' })).toBe(true);
  });

  // info 测试用例 8: isMcpToolDisabledBySource 空列表
  it('isMcpToolDisabledBySource 空 disabledTools 返回 false', () => {
    const server = { name: 'srv', disabledTools: [] };
    expect(isMcpToolDisabledBySource(server, { name: 'any' })).toBe(false);
  });

  // info 测试用例 9: isMcpToolDisabledBySource undefined
  it('isMcpToolDisabledBySource undefined disabledTools 返回 false', () => {
    // info 运行时可能传入 undefined,函数通过可选链兼容处理
    const server = { name: 'srv', disabledTools: undefined } as unknown as Pick<McpServerConfig, 'name' | 'disabledTools'>;
    expect(isMcpToolDisabledBySource(server, { name: 'any' })).toBe(false);
  });

  // info 测试用例 10: isMcpToolForcePromptBySource 强制 prompt
  it('isMcpToolForcePromptBySource 强制 prompt 返回 true', () => {
    const server = { name: 'srv', disabledAutoApproveTools: ['sensitive'] };
    expect(isMcpToolForcePromptBySource(server, { name: 'sensitive' })).toBe(true);
    expect(isMcpToolForcePromptBySource(server, { name: 'normal' })).toBe(false);
  });

  // info 测试用例 11: resolveMcpSourceToolAccess 被禁用
  it('resolveMcpSourceToolAccess 被禁用返回 enabled=false', () => {
    const server = { name: 'srv', disabledTools: ['t1'], disabledAutoApproveTools: [] };
    const access = resolveMcpSourceToolAccess(server, { name: 't1' });
    expect(access.enabled).toBe(false);
    expect(access.approval).toBe('prompt');
  });

  // info 测试用例 12: resolveMcpSourceToolAccess 强制 prompt
  it('resolveMcpSourceToolAccess 强制 prompt 返回 enabled=true approval=prompt', () => {
    const server = { name: 'srv', disabledTools: [], disabledAutoApproveTools: ['t1'] };
    const access = resolveMcpSourceToolAccess(server, { name: 't1' });
    expect(access.enabled).toBe(true);
    expect(access.approval).toBe('prompt');
  });

  // info 测试用例 13: resolveMcpSourceToolAccess 默认自动批准
  it('resolveMcpSourceToolAccess 默认返回 auto 批准', () => {
    const server = { name: 'srv', disabledTools: [], disabledAutoApproveTools: [] };
    const access = resolveMcpSourceToolAccess(server, { name: 't1' });
    expect(access.enabled).toBe(true);
    expect(access.approval).toBe('auto');
  });

  // info 测试用例 14: filterEnabledTools 移除被禁用工具
  it('filterEnabledTools 移除被禁用工具,保留可用工具', () => {
    const server = { name: 'srv', disabledTools: ['bad'], disabledAutoApproveTools: [] };
    const tools = [
      { name: 'good' },
      { name: 'bad' },
      { name: 'other-good' },
    ];
    const filtered = filterEnabledTools(server, tools);
    expect(filtered).toHaveLength(2);
    expect(filtered.map((t) => t.name)).toEqual(['good', 'other-good']);
  });

  // info 测试用例 15: buildMcpWireToolId camelCase 转换
  it('buildMcpWireToolId 将 server 名转换为 camelCase', () => {
    expect(buildMcpWireToolId('my-server', 'search')).toBe('mcp__myServer__search');
    // info 共享 toCamelCase 先做 toLowerCase 再转换，首段无大写保留
    expect(buildMcpWireToolId('My_Server', 'fetch')).toBe('mcp__myServer__fetch');
  });

  // info 测试用例 16: buildMcpWireWildcard 通配符
  it('buildMcpWireWildcard 生成通配符', () => {
    expect(buildMcpWireWildcard('my-server')).toBe('mcp__myServer__*');
  });
});

// info ============ IDE agent 侧 MCP 工具曝光决策测试 ============

describe('IDE agent: resolveIdeMcpToolExposure 曝光决策', () => {
  // info 测试用例 1: 设置页启用的 server 工具直接注入且免审批
  // info 核心回归:此前仅 ide./market/autoApproveTools 三类注入,用户自行导入(source=imported)
  // info 的 server 工具被静默丢弃——设置页可见却对 agent 完全不可见
  it('启用 server 的普通工具注入且不需要审批', () => {
    const server = { name: 'zai-mcp-server' };
    expect(resolveIdeMcpToolExposure(server, { name: 'image_understand' })).toEqual({
      inject: true,
      requiresApproval: false,
    });
  });

  // info 测试用例 2: 源级 disabledTools 命中 → 不注入
  it('源级禁用的工具不注入', () => {
    const server = { name: 'srv', disabledTools: ['secret'] };
    expect(resolveIdeMcpToolExposure(server, { name: 'secret' })).toEqual({
      inject: false,
      requiresApproval: false,
    });
    // info 同 server 未禁用工具仍正常注入
    expect(resolveIdeMcpToolExposure(server, { name: 'safe' })).toEqual({
      inject: true,
      requiresApproval: false,
    });
  });

  // info 测试用例 3: 源级 disabledAutoApproveTools 命中 → 注入但需审批
  it('源级强制审批的工具注入但需要审批', () => {
    const server = { name: 'srv', disabledAutoApproveTools: ['dangerous'] };
    expect(resolveIdeMcpToolExposure(server, { name: 'dangerous' })).toEqual({
      inject: true,
      requiresApproval: true,
    });
    // info 未命中强制审批的同 server 其他工具免审批
    expect(resolveIdeMcpToolExposure(server, { name: 'safe' })).toEqual({
      inject: true,
      requiresApproval: false,
    });
  });

  // info 测试用例 4: 同时命中禁用与强制审批 → 禁用优先(不注入)
  it('同时命中禁用与强制审批时禁用优先', () => {
    const server = { name: 'srv', disabledTools: ['t'], disabledAutoApproveTools: ['t'] };
    expect(resolveIdeMcpToolExposure(server, { name: 't' })).toEqual({
      inject: false,
      requiresApproval: false,
    });
  });

  // info 测试用例 5: 通配符禁用整个 server → 全部工具不注入
  it('通配符禁用整个 server 时所有工具不注入', () => {
    const server = { name: 'my-server', disabledTools: ['mcp__myServer__*'] };
    expect(resolveIdeMcpToolExposure(server, { name: 'search' }).inject).toBe(false);
    expect(resolveIdeMcpToolExposure(server, { name: 'fetch' }).inject).toBe(false);
  });

  // info 测试用例 6: 通配符强制审批整个 server → 全部工具注入但需审批
  it('通配符强制审批整个 server 时所有工具注入但需审批', () => {
    const server = { name: 'my-server', disabledAutoApproveTools: ['mcp__myServer__*'] };
    expect(resolveIdeMcpToolExposure(server, { name: 'search' })).toEqual({
      inject: true,
      requiresApproval: true,
    });
    expect(resolveIdeMcpToolExposure(server, { name: 'fetch' }).requiresApproval).toBe(true);
  });
});

// info ============ McpClientRuntime.listToolsFromCache 源级过滤测试 ============

describe('P2-1: McpClientRuntime.listToolsFromCache 源级过滤', () => {
  // info 测试用例 1: 裸名禁用的工具不出现在列表中
  it('裸名禁用的工具被过滤', () => {
    injectManagedServer('srv-list-1', {
      disabledTools: ['search'],
    });
    const tools = McpClientRuntime.listToolsFromCache('srv-list-1');
    expect(tools.map((t) => t.name)).toEqual(['fetch']);
  });

  // info 测试用例 2: 通配符禁用所有工具
  it('通配符禁用整个 server 的工具,返回空列表', () => {
    injectManagedServer('srv-list-2', {
      name: 'my-server',
      disabledTools: ['mcp__myServer__*'],
    });
    const tools = McpClientRuntime.listToolsFromCache('srv-list-2');
    expect(tools).toHaveLength(0);
  });

  // info 测试用例 3: 完整限定名禁用单个工具
  it('完整限定名禁用单个工具', () => {
    injectManagedServer('srv-list-3', {
      name: 'my-server',
      disabledTools: ['mcp__myServer__search'],
    });
    const tools = McpClientRuntime.listToolsFromCache('srv-list-3');
    expect(tools.map((t) => t.name)).toEqual(['fetch']);
  });

  // info 测试用例 4: 不存在的 server 返回空列表
  it('不存在的 server 返回空列表', () => {
    const tools = McpClientRuntime.listToolsFromCache('non-existent');
    expect(tools).toEqual([]);
  });

  // info 测试用例 5: 无禁用规则时返回全部工具
  it('无禁用规则时返回全部工具', () => {
    injectManagedServer('srv-list-5', {
      disabledTools: [],
    });
    const tools = McpClientRuntime.listToolsFromCache('srv-list-5');
    expect(tools).toHaveLength(2);
  });
});

// info ============ McpClientRuntime.getTools 源级过滤测试 ============

describe('P2-1: McpClientRuntime.getTools 源级过滤', () => {
  // info 测试用例 1: getTools 同样过滤被禁用工具
  it('getTools 过滤被禁用工具', () => {
    injectManagedServer('srv-get-1', {
      disabledTools: ['search'],
    });
    const tools = McpClientRuntime.getTools('srv-get-1');
    expect(tools.map((t) => t.name)).toEqual(['fetch']);
  });
});

// info ============ McpClientRuntime.callTool 源级策略检查测试 ============

describe('P2-1: McpClientRuntime.callTool 源级策略检查', () => {
  // info 测试用例 1: 裸名禁用的工具调用返回错误
  it('裸名禁用的工具调用返回 isError=true', async () => {
    const mockClient = { callTool: jest.fn().mockResolvedValue({ content: [{ type: 'text', text: 'ok' }] }) };
    injectManagedServer('srv-call-1', {
      disabledTools: ['search'],
      client: mockClient,
    });

    const result = await McpClientRuntime.callTool('srv-call-1', 'search', {});

    expect(result.isError).toBe(true);
    expect(result.content[0]).toMatchObject({ type: 'text' });
    // info 裸名禁用同时被工具级管理和源级策略命中,工具级管理先返回
    expect((result.content[0] as { text: string }).text).toContain('禁用');
    // info client.callTool 不应被调用
    expect(mockClient.callTool).not.toHaveBeenCalled();
  });

  // info 测试用例 2: 通配符禁用的工具调用返回错误
  it('通配符禁用的工具调用返回 isError=true', async () => {
    const mockClient = { callTool: jest.fn().mockResolvedValue({ content: [{ type: 'text', text: 'ok' }] }) };
    injectManagedServer('srv-call-2', {
      name: 'my-server',
      disabledTools: ['mcp__myServer__*'],
      client: mockClient,
    });

    const result = await McpClientRuntime.callTool('srv-call-2', 'any-tool', {});

    expect(result.isError).toBe(true);
    expect(mockClient.callTool).not.toHaveBeenCalled();
  });

  // info 测试用例 3: 完整限定名禁用的工具调用返回错误
  it('完整限定名禁用的工具调用返回 isError=true', async () => {
    const mockClient = { callTool: jest.fn().mockResolvedValue({ content: [{ type: 'text', text: 'ok' }] }) };
    injectManagedServer('srv-call-3', {
      name: 'my-server',
      disabledTools: ['mcp__myServer__search'],
      client: mockClient,
    });

    const result = await McpClientRuntime.callTool('srv-call-3', 'search', {});

    expect(result.isError).toBe(true);
    expect(mockClient.callTool).not.toHaveBeenCalled();
  });

  // info 测试用例 4: 未禁用的工具正常调用
  it('未禁用的工具正常调用,client.callTool 被触发', async () => {
    const mockClient = { callTool: jest.fn().mockResolvedValue({ content: [{ type: 'text', text: 'success' }] }) };
    injectManagedServer('srv-call-4', {
      disabledTools: ['search'],
      client: mockClient,
    });

    const result = await McpClientRuntime.callTool('srv-call-4', 'fetch', {});

    expect(result.isError).toBe(false);
    expect((result.content[0] as { text: string }).text).toBe('success');
    expect(mockClient.callTool).toHaveBeenCalledTimes(1);
  });

  // info 测试用例 5: 无禁用规则时所有工具可调用
  it('无禁用规则时工具可正常调用', async () => {
    const mockClient = { callTool: jest.fn().mockResolvedValue({ content: [{ type: 'text', text: 'ok' }] }) };
    injectManagedServer('srv-call-5', {
      disabledTools: [],
      client: mockClient,
    });

    const result = await McpClientRuntime.callTool('srv-call-5', 'search', {});

    expect(result.isError).toBe(false);
    expect(mockClient.callTool).toHaveBeenCalledTimes(1);
  });

  // info 测试用例 6: 源级策略独有命中(工具级 includes 不命中,源级规则命中)
  // info disabledTools 包含通配符,简单 includes 不匹配 'search',但源级规则匹配
  it('通配符规则下,工具级 includes 不命中但源级策略命中,返回 isError=true', async () => {
    const mockClient = { callTool: jest.fn().mockResolvedValue({ content: [{ type: 'text', text: 'ok' }] }) };
    injectManagedServer('srv-call-6', {
      name: 'my-server',
      // info 通配符规则:简单 includes('search') 不命中,但源级 matchesMcpSourceToolRule 命中
      disabledTools: ['mcp__myServer__*'],
      client: mockClient,
    });

    const result = await McpClientRuntime.callTool('srv-call-6', 'search', {});

    expect(result.isError).toBe(true);
    // info 源级策略独有命中,返回源级策略消息
    expect((result.content[0] as { text: string }).text).toContain('源级策略禁用');
    expect(mockClient.callTool).not.toHaveBeenCalled();
  });

  // info 测试用例 7: 完整限定名规则下,工具级 includes 不命中,源级策略命中
  it('完整限定名规则下,源级策略独有命中', async () => {
    const mockClient = { callTool: jest.fn().mockResolvedValue({ content: [{ type: 'text', text: 'ok' }] }) };
    injectManagedServer('srv-call-7', {
      name: 'my-server',
      disabledTools: ['mcp__myServer__fetch'],
      client: mockClient,
    });

    const result = await McpClientRuntime.callTool('srv-call-7', 'fetch', {});

    expect(result.isError).toBe(true);
    expect((result.content[0] as { text: string }).text).toContain('源级策略禁用');
    expect(mockClient.callTool).not.toHaveBeenCalled();
  });
});
