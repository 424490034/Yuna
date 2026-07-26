/**
 * @jest-environment node
 */
// info MCP 工具到 ai-sdk Tool 转换器单元测试
// info 覆盖 buildToolName / isMcpToolForServer / buildMcpToolEntry / syncMcpToolsToRegistry / buildMcpToolEntriesForAgent

// info mock logger 避免 Electron 依赖链加载失败
jest.mock('../../../../../logger', () => ({
  aiLogger: {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
  },
}));

// info mock McpServerStore 避免数据库依赖
jest.mock('../../../../../nodeServer/store/ai/mcp', () => ({
  McpServerStore: {
    getAll: jest.fn().mockResolvedValue([]),
    getById: jest.fn().mockResolvedValue(null),
  },
}));

// info mock mcpSourcePolicy,便于在测试中控制禁用/强制 prompt 行为
jest.mock('../../../../mcp/mcpSourcePolicy', () => ({
  isMcpToolDisabledBySource: jest.fn().mockReturnValue(false),
  isMcpToolForcePromptBySource: jest.fn().mockReturnValue(false),
}));

// info mock McpClientRuntime,避免真实 MCP 连接
jest.mock('../../../../mcp/McpClientRuntime', () => ({
  McpClientRuntime: {
    getTools: jest.fn().mockReturnValue([]),
    getRuntimeInfo: jest.fn().mockReturnValue({ serverId: '', status: 'disconnected' }),
    callTool: jest.fn(),
  },
}));

import {
  buildToolName,
  isMcpToolForServer,
  buildMcpToolEntry,
  syncMcpToolsToRegistry,
  buildMcpToolEntriesForAgent,
} from '../mcpTools';
import { McpServerStore } from '../../../../../nodeServer/store/ai/mcp';
import { McpClientRuntime } from '../../../../mcp/McpClientRuntime';
import {
  isMcpToolDisabledBySource,
  isMcpToolForcePromptBySource,
} from '../../../../mcp/mcpSourcePolicy';
import type { McpServerConfig, McpTool } from '../../../../mcp/types';

// info 构造合法的 McpServerConfig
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

// info 构造合法的 McpTool
function makeTool(overrides: Partial<McpTool> = {}): McpTool {
  return {
    name: 'search',
    description: '搜索工具',
    inputSchema: { type: 'object', properties: {} },
    serverId: 'srv-1',
    serverName: 'my-server',
    ...overrides,
  };
}

// info 每个测试后清理所有 mock
afterEach(() => {
  jest.clearAllMocks();
});

describe('mcp/mcpTools: buildToolName', () => {
  // info 测试 1: 标准名称生成
  it('生成标准工具名 mcp__<server>__<tool>', () => {
    expect(buildToolName('my-server', 'search')).toBe('mcp__my-server__search');
  });

  // info 测试 2: 特殊字符替换为下划线
  it('特殊字符替换为下划线', () => {
    expect(buildToolName('my.server', 'my.tool')).toBe('mcp__my_server__my_tool');
  });

  // info 测试 3: 超长名称截断并附加 hash 后缀
  it('超长名称截断后附加 hash 后缀,长度不超过 63', () => {
    const longToolName = 'a'.repeat(100);
    const name = buildToolName('srv', longToolName);
    expect(name.length).toBeLessThanOrEqual(63);
    expect(name.startsWith('mcp__srv__')).toBe(true);
    // info 截断后包含 hash 分隔符 _
    expect(name).toMatch(/_[a-z0-9]{6}$/);
  });

  // info 测试 4: 相同输入产生相同 hash(确定性)
  it('相同输入产生相同的截断名称', () => {
    const longToolName = 'a'.repeat(100);
    expect(buildToolName('srv', longToolName)).toBe(buildToolName('srv', longToolName));
  });
});

describe('mcp/mcpTools: isMcpToolForServer', () => {
  // info 测试 1: 命中前缀返回 true
  it('工具名匹配 server 前缀返回 true', () => {
    expect(isMcpToolForServer('mcp__my-server__search', 'my-server')).toBe(true);
  });

  // info 测试 2: 不匹配返回 false
  it('工具名不匹配 server 前缀返回 false', () => {
    expect(isMcpToolForServer('mcp__other-server__search', 'my-server')).toBe(false);
  });

  // info 测试 3: server 名含特殊字符时安全化后比较
  it('server 名含特殊字符时安全化后比较', () => {
    expect(isMcpToolForServer('mcp__my_server__search', 'my.server')).toBe(true);
  });
});

describe('mcp/mcpTools: buildMcpToolEntry', () => {
  // info 测试 1: 标准构建
  it('构建标准 ToolEntry', () => {
    const server = makeServer();
    const tool = makeTool();
    const entry = buildMcpToolEntry(server, tool, [server]);

    expect(entry.name).toBe('mcp__my-server__search');
    expect(entry.namespace).toBe('mcp:my-server');
    expect(entry.description).toBe('搜索工具');
    expect(entry.defer).toBe('auto');
    expect(entry.tool).toBeDefined();
    expect(typeof entry.tool).toBe('object');
  });

  // info 测试 2: 缺少 description 时用 tool name 兜底
  it('缺少 description 时用 tool name 兜底', () => {
    const server = makeServer();
    const tool = makeTool({ description: undefined });
    const entry = buildMcpToolEntry(server, tool, [server]);
    expect(entry.description).toBe('search');
  });

  // info 测试 3: 强制 prompt 时 defer 为 never
  it('强制 prompt 的工具 defer 为 never', () => {
    (isMcpToolForcePromptBySource as jest.Mock).mockReturnValue(true);
    const server = makeServer();
    const tool = makeTool();
    const entry = buildMcpToolEntry(server, tool, [server]);
    expect(entry.defer).toBe('never');
  });

  // info 测试 4: 普通工具 defer 为 auto
  it('普通工具 defer 为 auto', () => {
    (isMcpToolForcePromptBySource as jest.Mock).mockReturnValue(false);
    const server = makeServer();
    const tool = makeTool();
    const entry = buildMcpToolEntry(server, tool, [server]);
    expect(entry.defer).toBe('auto');
  });

  // info 测试 5: applies 按 enabledToolIds 过滤
  it('applies 在 enabledToolIds 为空时返回 true', () => {
    const server = makeServer();
    const tool = makeTool();
    const entry = buildMcpToolEntry(server, tool, [server]);
    expect(entry.applies!({ featureType: 'app', enabledToolIds: new Set() })).toBe(true);
  });

  // info 测试 6: applies 在 enabledToolIds 命中时返回 true
  it('applies 在 enabledToolIds 命中工具名时返回 true', () => {
    const server = makeServer();
    const tool = makeTool();
    const entry = buildMcpToolEntry(server, tool, [server]);
    expect(
      entry.applies!({
        featureType: 'app',
        enabledToolIds: new Set(['mcp__my-server__search']),
      }),
    ).toBe(true);
  });

  // info 测试 7: applies 在 enabledToolIds 未命中时返回 false
  it('applies 在 enabledToolIds 未命中工具名时返回 false', () => {
    const server = makeServer();
    const tool = makeTool();
    const entry = buildMcpToolEntry(server, tool, [server]);
    expect(
      entry.applies!({
        featureType: 'app',
        enabledToolIds: new Set(['other-tool']),
      }),
    ).toBe(false);
  });
});

describe('mcp/mcpTools: syncMcpToolsToRegistry', () => {
  // info 测试 1: 没有活跃 server 时正常完成
  it('没有活跃 server 时正常完成', async () => {
    (McpServerStore.getAll as jest.Mock).mockResolvedValue([]);
    await expect(syncMcpToolsToRegistry()).resolves.toBeUndefined();
  });

  // info 测试 2: 活跃 server runtime 非 connected 时跳过
  it('活跃 server runtime 非 connected 时跳过', async () => {
    const server = makeServer();
    (McpServerStore.getAll as jest.Mock).mockResolvedValue([server]);
    (McpClientRuntime.getRuntimeInfo as jest.Mock).mockReturnValue({
      serverId: server.id,
      status: 'disconnected',
    });
    await syncMcpToolsToRegistry();
    // info getTools 不应被调用
    expect(McpClientRuntime.getTools).not.toHaveBeenCalled();
  });

  // info 测试 3: connected server 触发 getTools
  it('connected server 触发 getTools', async () => {
    const server = makeServer();
    const tool = makeTool();
    (McpServerStore.getAll as jest.Mock).mockResolvedValue([server]);
    (McpClientRuntime.getRuntimeInfo as jest.Mock).mockReturnValue({
      serverId: server.id,
      status: 'connected',
    });
    (McpClientRuntime.getTools as jest.Mock).mockReturnValue([tool]);
    (isMcpToolDisabledBySource as jest.Mock).mockReturnValue(false);

    await syncMcpToolsToRegistry();

    expect(McpClientRuntime.getTools).toHaveBeenCalledWith(server.id);
  });

  // info 测试 4: selectedToolIds 缩范围时,未命中的 server 不被读取
  it('selectedToolIds 未命中时跳过该 server', async () => {
    const server = makeServer();
    (McpServerStore.getAll as jest.Mock).mockResolvedValue([server]);
    (McpClientRuntime.getRuntimeInfo as jest.Mock).mockReturnValue({
      serverId: server.id,
      status: 'connected',
    });

    await syncMcpToolsToRegistry({
      selectedToolIds: new Set(['mcp__other-server__tool']),
    });

    // info 未命中 my-server,不读 tools
    expect(McpClientRuntime.getTools).not.toHaveBeenCalled();
  });

  // info 测试 5: 源级禁用的工具不进 freshNames
  it('源级禁用的工具跳过', async () => {
    const server = makeServer();
    const tool = makeTool();
    (McpServerStore.getAll as jest.Mock).mockResolvedValue([server]);
    (McpClientRuntime.getRuntimeInfo as jest.Mock).mockReturnValue({
      serverId: server.id,
      status: 'connected',
    });
    (McpClientRuntime.getTools as jest.Mock).mockReturnValue([tool]);
    (isMcpToolDisabledBySource as jest.Mock).mockReturnValue(true);

    // info 不抛异常即视为通过(禁用工具仅被跳过)
    await expect(syncMcpToolsToRegistry()).resolves.toBeUndefined();
  });
});

describe('mcp/mcpTools: buildMcpToolEntriesForAgent', () => {
  // info 测试 1: 空 mcpServerIds 返回空数组
  it('空 mcpServerIds 返回空数组', async () => {
    const entries = await buildMcpToolEntriesForAgent([]);
    expect(entries).toEqual([]);
  });

  // info 测试 2: 声明的 server 不活跃时返回空
  it('声明的 server 不活跃时返回空', async () => {
    const inactiveServer = makeServer({ id: 'srv-2', isActive: false });
    (McpServerStore.getAll as jest.Mock).mockResolvedValue([inactiveServer]);

    const entries = await buildMcpToolEntriesForAgent(['srv-2']);
    expect(entries).toEqual([]);
  });

  // info 测试 3: runtime 非 connected 时跳过
  it('runtime 非 connected 时跳过', async () => {
    const server = makeServer();
    (McpServerStore.getAll as jest.Mock).mockResolvedValue([server]);
    (McpClientRuntime.getRuntimeInfo as jest.Mock).mockReturnValue({
      serverId: server.id,
      status: 'error',
    });

    const entries = await buildMcpToolEntriesForAgent([server.id]);
    expect(entries).toEqual([]);
  });

  // info 测试 4: 正常返回工具条目
  it('正常返回工具条目', async () => {
    const server = makeServer();
    const tool = makeTool();
    (McpServerStore.getAll as jest.Mock).mockResolvedValue([server]);
    (McpClientRuntime.getRuntimeInfo as jest.Mock).mockReturnValue({
      serverId: server.id,
      status: 'connected',
    });
    (McpClientRuntime.getTools as jest.Mock).mockReturnValue([tool]);
    (isMcpToolDisabledBySource as jest.Mock).mockReturnValue(false);

    const entries = await buildMcpToolEntriesForAgent([server.id]);
    expect(entries).toHaveLength(1);
    expect(entries[0].name).toBe('mcp__my-server__search');
  });

  // info 测试 5: 源级禁用的工具不出现
  it('源级禁用的工具被过滤', async () => {
    const server = makeServer();
    const tool1 = makeTool({ name: 'enabled-tool' });
    const tool2 = makeTool({ name: 'disabled-tool' });
    (McpServerStore.getAll as jest.Mock).mockResolvedValue([server]);
    (McpClientRuntime.getRuntimeInfo as jest.Mock).mockReturnValue({
      serverId: server.id,
      status: 'connected',
    });
    (McpClientRuntime.getTools as jest.Mock).mockReturnValue([tool1, tool2]);
    // info 第二个工具被禁用
    (isMcpToolDisabledBySource as jest.Mock).mockImplementation(
      (_server, t: { name: string }) => t.name === 'disabled-tool',
    );

    const entries = await buildMcpToolEntriesForAgent([server.id]);
    expect(entries).toHaveLength(1);
    expect(entries[0].name).toContain('enabled-tool');
  });

  // info 测试 6: enabledToolIds 工具级白名单过滤
  it('enabledToolIds 工具级白名单过滤', async () => {
    const server = makeServer();
    const tool1 = makeTool({ name: 't1' });
    const tool2 = makeTool({ name: 't2' });
    (McpServerStore.getAll as jest.Mock).mockResolvedValue([server]);
    (McpClientRuntime.getRuntimeInfo as jest.Mock).mockReturnValue({
      serverId: server.id,
      status: 'connected',
    });
    (McpClientRuntime.getTools as jest.Mock).mockReturnValue([tool1, tool2]);
    (isMcpToolDisabledBySource as jest.Mock).mockReturnValue(false);

    const entries = await buildMcpToolEntriesForAgent(
      [server.id],
      new Set(['mcp__my-server__t1']),
    );
    expect(entries).toHaveLength(1);
    expect(entries[0].name).toBe('mcp__my-server__t1');
  });
});
