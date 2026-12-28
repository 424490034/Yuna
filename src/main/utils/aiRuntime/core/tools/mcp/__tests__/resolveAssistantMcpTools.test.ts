/**
 * @jest-environment node
 */
// info 从 Agent 配置解析 MCP 工具集单元测试
// info 覆盖 getEffectiveMcpMode / resolveAssistantMcpTools / resolveAssistantMcpToolIds

// info mock logger 避免 Electron 依赖链加载失败
jest.mock('../../../../../logger', () => ({
  aiLogger: {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
  },
}));

// info mock McpServerStore
jest.mock('../../../../../nodeServer/store/ai/mcp', () => ({
  McpServerStore: {
    getAll: jest.fn().mockResolvedValue([]),
    getById: jest.fn().mockResolvedValue(null),
  },
}));

// info mock mcpSourcePolicy
jest.mock('../../../../mcp/mcpSourcePolicy', () => ({
  isMcpToolDisabledBySource: jest.fn().mockReturnValue(false),
}));

// info mock McpClientRuntime
jest.mock('../../../../mcp/McpClientRuntime', () => ({
  McpClientRuntime: {
    getTools: jest.fn().mockReturnValue([]),
    getRuntimeInfo: jest.fn().mockReturnValue({ serverId: '', status: 'connected' }),
  },
}));

import {
  getEffectiveMcpMode,
  resolveAssistantMcpTools,
  resolveAssistantMcpToolIds,
  type AgentMcpConfig,
} from '../resolveAssistantMcpTools';
import { McpServerStore } from '../../../../../nodeServer/store/ai/mcp';
import { McpClientRuntime } from '../../../../mcp/McpClientRuntime';
import { isMcpToolDisabledBySource } from '../../../../mcp/mcpSourcePolicy';
import type { McpServerConfig, McpTool } from '../../../../mcp/types';

// info 构造 McpServerConfig
function makeServer(overrides: Partial<McpServerConfig> = {}): McpServerConfig {
  return {
    id: 'srv-1',
    name: 'my-server',
    transport: 'stdio',
    autoStart: false,
    autoApproveTools: [],
    disabledTools: [],
    disabledAutoApproveTools: [],
    isTrusted: true,
    sortOrder: 0,
    isActive: true,
    shareWithOpenclaw: false,
    createdAt: 0,
    updatedAt: 0,
    ...overrides,
  };
}

// info 构造 McpTool
function makeTool(overrides: Partial<McpTool> = {}): McpTool {
  return {
    name: 'search',
    description: '搜索',
    inputSchema: { type: 'object' },
    serverId: 'srv-1',
    serverName: 'my-server',
    ...overrides,
  };
}

afterEach(() => {
  jest.clearAllMocks();
});

describe('resolveAssistantMcpTools: getEffectiveMcpMode', () => {
  // info 测试 1: 显式 auto
  it('显式 auto 模式', () => {
    expect(getEffectiveMcpMode({ mcpServerIds: [], mcpMode: 'auto' })).toBe('auto');
  });

  // info 测试 2: 显式 disabled
  it('显式 disabled 模式', () => {
    expect(getEffectiveMcpMode({ mcpServerIds: ['x'], mcpMode: 'disabled' })).toBe('disabled');
  });

  // info 测试 3: 未指定 + 有 server → manual
  it('未指定但有 server 列表 → manual', () => {
    expect(getEffectiveMcpMode({ mcpServerIds: ['srv-1'] })).toBe('manual');
  });

  // info 测试 4: 未指定 + 无 server → disabled
  it('未指定且无 server → disabled', () => {
    expect(getEffectiveMcpMode({ mcpServerIds: [] })).toBe('disabled');
  });

  // info 测试 5: 显式 manual
  it('显式 manual 模式', () => {
    expect(getEffectiveMcpMode({ mcpServerIds: ['srv-1'], mcpMode: 'manual' })).toBe('manual');
  });
});

describe('resolveAssistantMcpTools: resolveAssistantMcpTools', () => {
  // info 测试 1: disabled 模式直接返回空
  it('disabled 模式返回空', async () => {
    const config: AgentMcpConfig = {
      mcpServerIds: ['srv-1'],
      mcpMode: 'disabled',
    };
    const result = await resolveAssistantMcpTools(config);
    expect(result.servers).toEqual([]);
    expect(result.tools).toEqual([]);
    // info 不应访问 McpServerStore
    expect(McpServerStore.getAll).not.toHaveBeenCalled();
  });

  // info 测试 2: manual 模式但无活跃 server
  it('manual 模式无活跃 server 返回空', async () => {
    (McpServerStore.getAll as jest.Mock).mockResolvedValue([]);
    const config: AgentMcpConfig = {
      mcpServerIds: ['srv-1'],
      mcpMode: 'manual',
    };
    const result = await resolveAssistantMcpTools(config);
    expect(result.servers).toEqual([]);
    expect(result.tools).toEqual([]);
  });

  // info 测试 3: auto 模式包含所有活跃 server
  it('auto 模式返回所有活跃 server 的工具', async () => {
    const server1 = makeServer({ id: 'srv-1', name: 'server-1' });
    const server2 = makeServer({ id: 'srv-2', name: 'server-2' });
    const tool1 = makeTool({ serverId: 'srv-1', serverName: 'server-1' });
    const tool2 = makeTool({ name: 'fetch', serverId: 'srv-2', serverName: 'server-2' });
    (McpServerStore.getAll as jest.Mock).mockResolvedValue([server1, server2]);
    (McpClientRuntime.getTools as jest.Mock).mockImplementation((id: string) => {
      if (id === 'srv-1') return [tool1];
      if (id === 'srv-2') return [tool2];
      return [];
    });

    const config: AgentMcpConfig = { mcpServerIds: [], mcpMode: 'auto' };
    const result = await resolveAssistantMcpTools(config);
    expect(result.servers).toHaveLength(2);
    expect(result.tools).toHaveLength(2);
  });

  // info 测试 4: manual 模式仅返回 agent 声明的 server
  it('传入 workspaceRoot 时按该工作区读取 server 配置', async () => {
    (McpServerStore.getAll as jest.Mock).mockResolvedValue([]);
    await resolveAssistantMcpTools(
      { mcpServerIds: [], mcpMode: 'auto' },
      { workspaceRoot: 'D:/ws' },
    );
    expect(McpServerStore.getAll).toHaveBeenCalledWith('D:/ws');
  });

  // info 测试 5: manual 模式仅返回 agent 声明的 server
  it('manual 模式仅返回声明的 server 工具', async () => {
    const server1 = makeServer({ id: 'srv-1', name: 'server-1' });
    const server2 = makeServer({ id: 'srv-2', name: 'server-2' });
    const tool1 = makeTool({ serverId: 'srv-1', serverName: 'server-1' });
    (McpServerStore.getAll as jest.Mock).mockResolvedValue([server1, server2]);
    (McpClientRuntime.getTools as jest.Mock).mockImplementation((id: string) =>
      id === 'srv-1' ? [tool1] : [],
    );

    const config: AgentMcpConfig = {
      mcpServerIds: ['srv-1'],
      mcpMode: 'manual',
    };
    const result = await resolveAssistantMcpTools(config);
    expect(result.servers).toHaveLength(1);
    expect(result.servers[0].id).toBe('srv-1');
    expect(result.tools).toHaveLength(1);
    expect(result.tools[0].name).toBe('search');
  });

  // info 测试 5: 源级禁用的工具被过滤
  it('源级禁用的工具被过滤', async () => {
    const server = makeServer();
    const tool1 = makeTool({ name: 'enabled' });
    const tool2 = makeTool({ name: 'disabled' });
    (McpServerStore.getAll as jest.Mock).mockResolvedValue([server]);
    (McpClientRuntime.getTools as jest.Mock).mockReturnValue([tool1, tool2]);
    (isMcpToolDisabledBySource as jest.Mock).mockImplementation(
      (_s, t: { name: string }) => t.name === 'disabled',
    );

    const config: AgentMcpConfig = {
      mcpServerIds: ['srv-1'],
      mcpMode: 'manual',
    };
    const result = await resolveAssistantMcpTools(config);
    expect(result.tools).toHaveLength(1);
    expect(result.tools[0].name).toBe('enabled');
  });

  // info 测试 6: server 声明但未活跃时被过滤
  it('声明的 server 未活跃时不返回', async () => {
    const inactive = makeServer({ id: 'srv-2', isActive: false });
    (McpServerStore.getAll as jest.Mock).mockResolvedValue([inactive]);

    const config: AgentMcpConfig = {
      mcpServerIds: ['srv-2'],
      mcpMode: 'manual',
    };
    const result = await resolveAssistantMcpTools(config);
    expect(result.servers).toEqual([]);
  });

  // info 测试 7: getTools 抛异常时该 server 被忽略,日志记录
  it('getTools 抛异常时该 server 被忽略', async () => {
    const server = makeServer();
    (McpServerStore.getAll as jest.Mock).mockResolvedValue([server]);
    (McpClientRuntime.getTools as jest.Mock).mockImplementation(() => {
      throw new Error('connect failed');
    });

    const config: AgentMcpConfig = {
      mcpServerIds: ['srv-1'],
      mcpMode: 'manual',
    };
    const result = await resolveAssistantMcpTools(config);
    // info 异常被捕获,server 不进 validServers
    expect(result.servers).toEqual([]);
    expect(result.tools).toEqual([]);
  });
});

describe('resolveAssistantMcpTools: resolveAssistantMcpToolIds', () => {
  // info 测试 1: disabled 返回空
  it('disabled 模式返回空数组', async () => {
    const ids = await resolveAssistantMcpToolIds({
      mcpServerIds: [],
      mcpMode: 'disabled',
    });
    expect(ids).toEqual([]);
  });

  // info 测试 2: 返回工具的完整限定名
  it('返回工具的完整限定名', async () => {
    const server = makeServer();
    const tool = makeTool({ name: 'search' });
    (McpServerStore.getAll as jest.Mock).mockResolvedValue([server]);
    (McpClientRuntime.getTools as jest.Mock).mockReturnValue([tool]);
    (isMcpToolDisabledBySource as jest.Mock).mockReturnValue(false);

    const ids = await resolveAssistantMcpToolIds({
      mcpServerIds: ['srv-1'],
      mcpMode: 'manual',
    });
    expect(ids).toEqual(['mcp__my_server_search']);
  });

  // info 测试 3: server 数据不一致(tool.serverName 不在 server 集合)时跳过
  it('tool.serverName 不在 server 集合时跳过', async () => {
    const server = makeServer({ name: 'real-name' });
    // info tool 的 serverName 与 server.name 不一致
    const tool = makeTool({ name: 'search', serverName: 'wrong-name' });
    (McpServerStore.getAll as jest.Mock).mockResolvedValue([server]);
    (McpClientRuntime.getTools as jest.Mock).mockReturnValue([tool]);

    const ids = await resolveAssistantMcpToolIds({
      mcpServerIds: ['srv-1'],
      mcpMode: 'manual',
    });
    expect(ids).toEqual([]);
  });

  // info 测试 4: 多 server 多工具聚合
  it('多 server 多工具聚合', async () => {
    const s1 = makeServer({ id: 'srv-1', name: 'first' });
    const s2 = makeServer({ id: 'srv-2', name: 'second' });
    const t1 = makeTool({ name: 'a', serverId: 'srv-1', serverName: 'first' });
    const t2 = makeTool({ name: 'b', serverId: 'srv-2', serverName: 'second' });
    (McpServerStore.getAll as jest.Mock).mockResolvedValue([s1, s2]);
    (McpClientRuntime.getTools as jest.Mock).mockImplementation((id: string) =>
      id === 'srv-1' ? [t1] : id === 'srv-2' ? [t2] : [],
    );

    const ids = await resolveAssistantMcpToolIds({
      mcpServerIds: [],
      mcpMode: 'auto',
    });
    expect(ids.sort()).toEqual(['mcp__first_a', 'mcp__second_b']);
  });
});
