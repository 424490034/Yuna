/**
 * @jest-environment node
 */
// info 工作区自带 MCP 全链路测试（8.5 验收 / 11.3-C4 静态等价）
// info 链路：工作区 .mcp.json → 发现 → 导入（autoStart 闭环）→ 信任门（pending-trust 可见）
// info → 用户确认信任（isTrusted 持久化）→ 连接成功 → 工具注册缓存 → 会话装配挂载

import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

// info mock logger 避免 Electron 依赖链加载失败
jest.mock('../../../logger', () => ({
  aiLogger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}));

// info mock ServerLogBuffer
jest.mock('../ServerLogBuffer', () => ({
  mcpServerLogBuffer: { append: jest.fn(), get: jest.fn().mockReturnValue([]), clearAll: jest.fn() },
}));

// info mock 配置库（SQLite 不参与；createConfig 捕获导入参数，getById 按需返回配置）
const storeState = {
  createConfig: jest.fn(),
  getById: jest.fn(),
  getAll: jest.fn(),
  updateConfig: jest.fn(),
  saveToolsCacheRaw: jest.fn(),
  getToolsCacheRaw: jest.fn(),
};
jest.mock('../../../nodeServer/store/ai/mcp', () => ({
  McpServerStore: storeState,
}));

// info mock transport：stdio 直连成功（stub transport 对象）
jest.mock('../transport/index', () => ({
  createTransport: jest.fn().mockResolvedValue({
    onclose: undefined,
    onerror: undefined,
    close: jest.fn().mockResolvedValue(undefined),
  }),
  getTransportCandidates: jest.fn().mockReturnValue(null),
  isTransportFallbackError: jest.fn().mockReturnValue(false),
  runTransportFallback: jest.fn(async (_candidates: unknown, attempt: (type: unknown) => Promise<unknown>) => attempt(undefined)),
}));

// info mock SDK Client：连接/工具发现全部成功（返回 demo 工具）
jest.mock('@modelcontextprotocol/sdk/client/index.js', () => ({
  Client: jest.fn().mockImplementation(() => ({
    connect: jest.fn().mockResolvedValue(undefined),
    listTools: jest.fn().mockResolvedValue({
      tools: [{ name: 'do_stuff', description: 'demo tool', inputSchema: { type: 'object', properties: {} } }],
    }),
    listResources: jest.fn().mockResolvedValue({ resources: [] }),
    listPrompts: jest.fn().mockResolvedValue({ prompts: [] }),
    getServerVersion: jest.fn().mockReturnValue({ version: '1.0.0' }),
    ping: jest.fn().mockResolvedValue({}),
    close: jest.fn().mockResolvedValue(undefined),
    setNotificationHandler: jest.fn(),
  })),
}));

// info mock 内置注册表与外部桥（装配层只验证接线，不拉起真实依赖链）
const createExternalMcpBridgeServerMock = jest.fn().mockReturnValue({ mocked: 'bridge' });
jest.mock('../builtins/registry', () => ({
  BuiltinMcpRegistry: { canCreate: jest.fn().mockReturnValue(false), createSessionInstance: jest.fn() },
}));
jest.mock('../../runtimes/externalMcpBridge', () => ({
  createExternalMcpBridgeServer: (...args: unknown[]) => createExternalMcpBridgeServerMock(...args),
}));

import { aiLogger } from '../../../logger';
import { McpClientRuntime } from '../McpClientRuntime';
import { importDiscoveredMcpServers, scanWorkspaceMcpConfigs } from '../workspaceDiscovery';
import { buildAgentMcpServers } from '../../runtimes/agentMcpServers';
import type { McpServerConfig } from '../types';

// info 全量 McpServerConfig 工厂（导入捕获参数 + 运行时必填字段）
function toFullConfig(captured: Record<string, unknown>, id: string): McpServerConfig {
  return {
    ...(captured as unknown as McpServerConfig),
    id,
    createdAt: 0,
    updatedAt: 0,
  };
}

beforeEach(() => {
  (aiLogger.warn as jest.Mock).mockClear();
  (aiLogger.info as jest.Mock).mockClear();
  storeState.createConfig.mockReset().mockResolvedValue({ id: 'srv-ws-1' });
  storeState.getById.mockReset().mockResolvedValue(null);
  storeState.getAll.mockReset().mockResolvedValue([]);
  storeState.updateConfig.mockReset().mockResolvedValue(undefined);
  storeState.saveToolsCacheRaw.mockReset().mockResolvedValue(undefined);
  storeState.getToolsCacheRaw.mockReset().mockResolvedValue(null);
  createExternalMcpBridgeServerMock.mockClear();
});

afterAll(async () => {
  await McpClientRuntime.shutdown();
});

describe('工作区自带 MCP 全链路（发现 → 信任 → 连接 → 注册）', () => {
  it('stdio server：导入带信任门 → pending-trust 可见 → 确认信任 → 连接并注册工具 → 装配挂载', async () => {
    // info 第一环：工作区根放置 .mcp.json，实文件扫描发现
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'ws-mcp-full-'));
    try {
      await fs.writeFile(
        path.join(root, '.mcp.json'),
        JSON.stringify({ mcpServers: { demo: { command: 'npx', args: ['-y', '@demo/mcp'] } } }),
        'utf-8',
      );
      const found = await scanWorkspaceMcpConfigs(root);
      expect(found).toHaveLength(1);
      expect(found[0]).toMatchObject({ name: 'demo', command: 'npx' });

      // info 第二环：导入落库——autoStart 开启（启用闭环）、stdio 不默认信任（安全门）
      await importDiscoveredMcpServers(found);
      expect(storeState.createConfig).toHaveBeenCalledTimes(1);
      const captured = storeState.createConfig.mock.calls[0][0] as Record<string, unknown>;
      expect(captured.autoStart).toBe(true);
      expect(captured.isTrusted).toBe(false);
      expect(captured.source).toBe('workspace');

      // info 第三环：连接期信任门——未信任 stdio 呈现 pending-trust（非静默失败）
      const config = toFullConfig(captured, 'srv-ws-1');
      storeState.getById.mockResolvedValue(config);
      const beforeTrust = await McpClientRuntime.connect(config.id);
      expect(beforeTrust.status).toBe('pending-trust');
      expect(beforeTrust.error).toContain('信任');

      // info 第四环：一次确认信任 → isTrusted 持久化 → 立即连接成功
      const afterTrust = await McpClientRuntime.trustServer(config.id);
      expect(storeState.updateConfig).toHaveBeenCalledWith(config.id, { isTrusted: true });
      expect(afterTrust.status).toBe('connected');
      expect(afterTrust.toolCount).toBe(1);

      // info 第五环：工具注册缓存——发现的服务器工具进入共享缓存
      const tools = McpClientRuntime.listToolsFromCache(config.id);
      expect(tools.map((tool) => tool.name)).toEqual(['do_stuff']);

      // info 第六环：会话装配挂载——已信任配置经外部桥投影为会话可用 MCP server
      const servers = await buildAgentMcpServers({
        mountedServers: new Set<string>(),
        externalServers: [{ ...config, isTrusted: true }],
      });
      expect(servers.demo).toBeDefined();
      expect(createExternalMcpBridgeServerMock).toHaveBeenCalledWith(config.id, 'demo');

      // info 收尾：断开清理定时器
      await McpClientRuntime.disconnect(config.id);
    } finally {
      await fs.rm(root, { recursive: true, force: true });
    }
  });

  it('未信任 stdio 在会话装配侧不静默：跳过挂载并输出告警', async () => {
    const untrusted = toFullConfig(
      { name: 'ghost', transport: 'stdio', command: 'npx', isTrusted: false, isActive: true },
      'srv-ws-2',
    );
    const servers = await buildAgentMcpServers({
      mountedServers: new Set<string>(),
      externalServers: [untrusted],
    });
    expect(servers.ghost).toBeUndefined();
    expect(aiLogger.warn).toHaveBeenCalledWith(
      expect.stringContaining('ghost'),
      expect.objectContaining({ serverId: 'srv-ws-2' }),
    );
  });

  it('已信任的后续会话：配置持久化 isTrusted=true 后装配直接挂载（信任闭环）', async () => {
    const trusted = toFullConfig(
      {
        name: 'demo',
        transport: 'stdio',
        command: 'npx',
        args: [],
        autoStart: true,
        isTrusted: true,
        source: 'workspace',
        isActive: true,
      },
      'srv-ws-3',
    );
    const servers = await buildAgentMcpServers({
      mountedServers: new Set<string>(),
      externalServers: [trusted],
    });
    expect(servers.demo).toBeDefined();
    expect(createExternalMcpBridgeServerMock).toHaveBeenCalledWith(trusted.id, 'demo');
  });
});
