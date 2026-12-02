/**
 * @jest-environment node
 */
// info 数据面真实链路测试：真实 stdio 与远程 server 经同一门面完成 discover/list/call
import path from 'node:path';
import { mcpDataPlane } from '..';
import { setMcpDataPlaneMode } from '../decision';
import { disposeLocalMcpHost } from '../../host/local';
import type { McpContentPart, McpServerConfig } from '../../types';
import { startRemoteMcpServer, type RemoteMcpServer } from '../../host/__tests__/helpers/remoteMcpServer';

// info 真实 stdio modern 夹具路径
const STDIO_FIXTURE = path.join(__dirname, '..', '..', 'host', '__tests__', 'fixtures', 'modernStdioServer.mjs');

// info 构造 stdio server 配置
function stdioConfig(): McpServerConfig {
  return {
    id: 'dp-stdio',
    name: 'dp-fixture',
    transport: 'stdio',
    command: process.execPath,
    args: [STDIO_FIXTURE],
    env: {},
    autoStart: true,
    autoApproveTools: [],
    disabledTools: [],
    disabledAutoApproveTools: [],
    isTrusted: true,
    sortOrder: 0,
    isActive: true,
    shareWithOpenclaw: false,
    timeout: 30000,
    createdAt: 0,
    updatedAt: 0,
  };
}

// info 构造远程 server 配置
function remoteConfig(url: string): McpServerConfig {
  return {
    id: 'dp-remote',
    name: 'dp-remote',
    transport: 'streamableHttp',
    baseUrl: url,
    headers: {},
    autoStart: true,
    autoApproveTools: [],
    disabledTools: [],
    disabledAutoApproveTools: [],
    isTrusted: true,
    sortOrder: 0,
    isActive: true,
    shareWithOpenclaw: false,
    timeout: 30000,
    createdAt: 0,
    updatedAt: 0,
  };
}

// info 取首个文本段
function textOf(content: McpContentPart[]): string {
  const part = content.find((item) => item.type === 'text');
  return part && part.type === 'text' ? part.text : '';
}

describe('McpDataPlane 真实 stdio 链路', () => {
  beforeEach(() => {
    setMcpDataPlaneMode('auto');
    mcpDataPlane.reset();
  });

  afterEach(async () => {
    mcpDataPlane.reset();
    await disposeLocalMcpHost();
    setMcpDataPlaneMode(undefined);
  });

  it(
    '两会话共享同一 modern 上游并完成 discover/list/call',
    async () => {
      const config = stdioConfig();
      const first = { sessionId: 'session-a' };
      const second = { sessionId: 'session-b' };

      const discover = await mcpDataPlane.discover(config, first);
      expect(discover.supportedVersions).toEqual(expect.arrayContaining(['2026-07-28']));

      const tools = await mcpDataPlane.listTools(config, first);
      expect(tools.map((tool) => tool.name)).toEqual(expect.arrayContaining(['echo', 'pid']));

      const echo = await mcpDataPlane.callTool(config, 'echo', { text: 'hi' }, {}, first);
      expect(textOf(echo.content)).toContain('hi');

      // info pid 工具返回上游进程号：两会话相同即证明共享同一 modern 上游
      const pidA = await mcpDataPlane.callTool(config, 'pid', {}, {}, first);
      const pidB = await mcpDataPlane.callTool(config, 'pid', {}, {}, second);
      expect(textOf(pidA.content)).not.toBe('');
      expect(textOf(pidA.content)).toBe(textOf(pidB.content));
    },
    60000,
  );
});

describe('McpDataPlane 真实远程链路', () => {
  let server: RemoteMcpServer | undefined;

  beforeEach(() => {
    setMcpDataPlaneMode('auto');
    mcpDataPlane.reset();
  });

  afterEach(async () => {
    mcpDataPlane.reset();
    await disposeLocalMcpHost();
    setMcpDataPlaneMode(undefined);
    await server?.close();
    server = undefined;
  });

  it(
    '远程 modern server 完成 discover/list/call，第二会话复用 modern 上游',
    async () => {
      server = await startRemoteMcpServer({ mode: 'modern' });
      const config = remoteConfig(server.url);
      const first = { sessionId: 'remote-a' };
      const second = { sessionId: 'remote-b' };

      const discover = await mcpDataPlane.discover(config, first);
      expect(discover.supportedVersions).toEqual(expect.arrayContaining(['2026-07-28']));

      const tools = await mcpDataPlane.listTools(config, first);
      expect(tools.map((tool) => tool.name)).toContain('echo');

      const call = await mcpDataPlane.callTool(config, 'echo', { text: 'x' }, {}, first);
      expect(textOf(call.content)).toBe('echo-ok');

      // info 第二会话复用 modern 上游：不应再次向上游发起 server/discover
      const discoverCount = server.stats.discover;
      await mcpDataPlane.discover(config, second);
      expect(server.stats.discover).toBe(discoverCount);
    },
    60000,
  );
});
