// info YunaCliTools 单元测试
// info 通过 mock McpServer 捕获 registerTool 并直接驱动工具 handler 验证真实行为链路

import { describe, it, expect, jest, beforeEach } from '@jest/globals';

// info 工具 handler 签名（registerTool 回调入参为解析后的入参对象）
type ToolHandler = (args: unknown) => Promise<unknown>;

// info 捕获容器：注册的工具名 → handler
const registeredTools = new Map<string, ToolHandler>();

// info 捕获容器：注册的工具名 → 元数据（description/inputSchema）
const registeredMeta = new Map<string, { description?: string; inputSchema?: unknown }>();

// info 测试隔离：mock MCP SDK McpServer（捕获 registerTool 便于直接驱动 handler）
jest.mock('@modelcontextprotocol/sdk/server/mcp.js', () => {
  return {
    McpServer: class {
      // info 捕获 registerTool 调用（名称/元数据/handler）
      registerTool(name: string, meta: { description?: string; inputSchema?: unknown }, handler: ToolHandler) {
        registeredTools.set(name, handler);
        registeredMeta.set(name, meta);
      }
      // info server 属性占位（既有断言依赖）
      server = {};
    },
  };
});

// info 测试隔离：mock BinaryManager（阻断真实 mise 二进制依赖链）
jest.mock('../../../../../binary/BinaryManager', () => ({
  BinaryManager: {
    searchRegistry: jest.fn(),
    installByName: jest.fn(),
    addCustomTool: jest.fn(),
    removeCustomTool: jest.fn(),
    getToolDefinitions: jest.fn(async () => []),
    getToolSnapshots: jest.fn(async () => ({})),
  },
}));

// info 测试隔离：mock bundled binaries 探测与运行时目录解析（不依赖真实文件系统）
jest.mock('fs', () => ({ existsSync: () => false }));
jest.mock('../../../../../binary/binaryEnv', () => ({
  getRuntimeBinDir: jest.fn(() => '/fake-bin-dir'),
}));

// info 从 mock 容器取回可控行为（工厂返回模块形状：{ BinaryManager: {...} }）
// info jest.Mock 泛型显式标注 Promise 返回：@jest/globals 的 Mock 默认 UnknownFunction，
// info ReturnType=unknown 会使 mockResolvedValue/mockRejectedValue 参数退化为 never 而无法赋值
type MockedBinaryManager = {
  searchRegistry: jest.Mock<(query: string) => Promise<unknown>>;
  installByName: jest.Mock<(name: string, version?: string) => Promise<unknown>>;
  addCustomTool: jest.Mock<(definition: unknown) => Promise<unknown>>;
  removeCustomTool: jest.Mock<(name: string) => Promise<unknown>>;
  getToolDefinitions: jest.Mock<() => Promise<Array<{ name: string; tool: string }>>>;
  getToolSnapshots: jest.Mock<
    () => Promise<Record<string, { fact: { status: string }; version?: string }>>
  >;
};

const mockedBinaryManager = (
  jest.requireMock('../../../../../binary/BinaryManager') as {
    BinaryManager: MockedBinaryManager;
  }
).BinaryManager;

// info 解析 MCP 工具返回的 JSON 文本内容
function parseContent(result: unknown): Record<string, unknown> {
  const content = (result as { content: Array<{ text: string }> }).content;
  return JSON.parse(content[0].text) as Record<string, unknown>;
}

describe('YunaCliTools', () => {
  beforeEach(async () => {
    jest.clearAllMocks();
    registeredTools.clear();
    registeredMeta.clear();
    // info 每个用例重建 server 完成三工具注册捕获
    const { createYunaCliToolsServer } = await import('../index');
    await createYunaCliToolsServer();
  });

  it('应注册 cli_list/cli_search/cli_install 三工具', () => {
    expect(registeredTools.size).toBe(3);
    expect(registeredTools.has('cli_list')).toBe(true);
    expect(registeredTools.has('cli_search')).toBe(true);
    expect(registeredTools.has('cli_install')).toBe(true);
  });

  it('cli_search 入参 schema 校验：空查询拒绝、合法查询通过', async () => {
    // info registerTool 直接接收 zod schema，经 safeParse 校验真实约束（空字符串 trim 后 min(1) 拒绝）
    const schema = registeredMeta.get('cli_search')?.inputSchema as {
      safeParse: (value: unknown) => { success: boolean };
    };
    expect(schema.safeParse({ query: '' }).success).toBe(false);
    expect(schema.safeParse({ query: '   ' }).success).toBe(false);
    expect(schema.safeParse({ query: 'uv' }).success).toBe(true);
  });

  it('cli_list 返回 bundled binaries 清单', async () => {
    const result = await registeredTools.get('cli_list')!({});
    const parsed = parseContent(result);
    const tools = parsed.tools as Array<{ name: string; status: string }>;
    expect(Array.isArray(tools)).toBe(true);
    expect(tools[0].name).toBe('rg');
    expect(['ready', 'unavailable']).toContain(tools[0].status);
  });

  it('cli_list 聚合工具定义与应用快照返回完整清单（recipe/version/status）', async () => {
    mockedBinaryManager.getToolDefinitions.mockResolvedValue([
      { name: 'uv', tool: 'pipx:uv' },
      { name: 'my-cli', tool: 'npm:my-cli' },
    ]);
    mockedBinaryManager.getToolSnapshots.mockResolvedValue({
      uv: { fact: { status: 'applied' }, version: '0.8.0' },
      'my-cli': { fact: { status: 'absent' } },
    });
    const result = await registeredTools.get('cli_list')!({});
    const parsed = parseContent(result);
    const tools = parsed.tools as Array<{
      name: string;
      recipe?: string;
      version?: string;
      status: string;
    }>;
    // info bundled rg 保留在清单
    expect(tools.some((t) => t.name === 'rg')).toBe(true);
    // info applied → ready，携带 recipe 与 version
    expect(tools.find((t) => t.name === 'uv')).toMatchObject({
      recipe: 'pipx:uv',
      version: '0.8.0',
      status: 'ready',
    });
    // info absent → not_installed，保留 recipe
    expect(tools.find((t) => t.name === 'my-cli')).toMatchObject({
      recipe: 'npm:my-cli',
      status: 'not_installed',
    });
  });

  it('cli_search 委托 BinaryManager.searchRegistry 且透传查询串', async () => {
    mockedBinaryManager.searchRegistry.mockResolvedValue([{ name: 'uv', tool: 'pipx:uv' }]);
    const result = await registeredTools.get('cli_search')!({ query: 'uv' });
    expect(mockedBinaryManager.searchRegistry).toHaveBeenCalledWith('uv');
    expect(parseContent(result)).toEqual([{ name: 'uv', tool: 'pipx:uv' }]);
  });

  it('cli_search registry 失败时返回 isError 结果（fail-visible）', async () => {
    mockedBinaryManager.searchRegistry.mockRejectedValue(new Error('mise registry failed'));
    const result = await registeredTools.get('cli_search')!({ query: 'uv' });
    expect((result as { isError?: boolean }).isError).toBe(true);
    expect(parseContent(result).error).toMatch(/mise registry failed/);
  });

  it('cli_install 新名称 → addCustomTool + installByName + 快照回读 applied', async () => {
    mockedBinaryManager.getToolDefinitions.mockResolvedValue([]);
    mockedBinaryManager.addCustomTool.mockResolvedValue(undefined);
    mockedBinaryManager.installByName.mockResolvedValue({ ok: true });
    mockedBinaryManager.getToolSnapshots.mockResolvedValue({
      'new-tool': { fact: { status: 'applied' }, version: '1.0.0' },
    });
    const result = await registeredTools.get('cli_install')!({
      name: 'new-tool',
      tool: 'npm:new-tool',
    });
    expect(mockedBinaryManager.addCustomTool).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'new-tool', tool: 'npm:new-tool' }),
    );
    expect(mockedBinaryManager.installByName).toHaveBeenCalledWith('new-tool');
    expect(parseContent(result).tool).toEqual({ name: 'new-tool', version: '1.0.0', status: 'ready' });
    expect((result as { isError?: boolean }).isError).toBeUndefined();
  });

  it('cli_install 同名同配方（preset）→ 直接 installByName 不写自定义定义', async () => {
    mockedBinaryManager.getToolDefinitions.mockResolvedValue([
      { name: 'claude-code', tool: 'npm:@anthropic-ai/claude-code' },
    ]);
    mockedBinaryManager.installByName.mockResolvedValue({ ok: true });
    mockedBinaryManager.getToolSnapshots.mockResolvedValue({
      'claude-code': { fact: { status: 'applied' }, version: '2.0.0' },
    });
    await registeredTools.get('cli_install')!({
      name: 'claude-code',
      tool: 'npm:@anthropic-ai/claude-code',
    });
    expect(mockedBinaryManager.installByName.mock.calls[0][0]).toBe('claude-code');
    expect(mockedBinaryManager.addCustomTool).not.toHaveBeenCalled();
  });

  it('cli_install 同名但配方变更 → 重建定义后安装', async () => {
    mockedBinaryManager.getToolDefinitions.mockResolvedValue([
      { name: 'my-cli', tool: 'npm:my-cli-old' },
    ]);
    mockedBinaryManager.removeCustomTool.mockResolvedValue(undefined);
    mockedBinaryManager.addCustomTool.mockResolvedValue(undefined);
    mockedBinaryManager.installByName.mockResolvedValue({ ok: true });
    mockedBinaryManager.getToolSnapshots.mockResolvedValue({
      'my-cli': { fact: { status: 'applied' }, version: '2.0.0' },
    });
    await registeredTools.get('cli_install')!({
      name: 'my-cli',
      tool: 'npm:my-cli-new',
    });
    expect(mockedBinaryManager.removeCustomTool).toHaveBeenCalledWith('my-cli');
    expect(mockedBinaryManager.addCustomTool).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'my-cli', tool: 'npm:my-cli-new' }),
    );
    expect(mockedBinaryManager.installByName).toHaveBeenCalledWith('my-cli');
  });

  it('cli_install 安装后快照非 applied → isError 结果', async () => {
    mockedBinaryManager.getToolDefinitions.mockResolvedValue([]);
    mockedBinaryManager.addCustomTool.mockResolvedValue(undefined);
    mockedBinaryManager.installByName.mockResolvedValue({ ok: true });
    mockedBinaryManager.getToolSnapshots.mockResolvedValue({
      'bad-tool': { fact: { status: 'absent' } },
    });
    const result = await registeredTools.get('cli_install')!({
      name: 'bad-tool',
      tool: 'npm:bad-tool',
    });
    expect((result as { isError?: boolean }).isError).toBe(true);
    expect(parseContent(result).tool).toEqual({ name: 'bad-tool', version: undefined, status: 'unavailable' });
  });

  it('cli_install preset 名冲突被 BinaryManager 拒绝且返回 isError', async () => {
    mockedBinaryManager.getToolDefinitions.mockResolvedValue([
      { name: 'claude-code', tool: 'npm:@anthropic-ai/claude-code' },
    ]);
    mockedBinaryManager.addCustomTool.mockRejectedValue(new Error('自定义工具名称与内置工具冲突'));
    const result = await registeredTools.get('cli_install')!({
      name: 'claude-code',
      tool: 'npm:other',
    });
    // info 配方变更走 remove+add 分支，add 被拒后整体失败透传
    expect(mockedBinaryManager.removeCustomTool).toHaveBeenCalledWith('claude-code');
    expect((result as { isError?: boolean }).isError).toBe(true);
    expect(parseContent(result).error).toMatch(/冲突/);
  });
});
