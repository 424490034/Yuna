/**
 * @jest-environment node
 */
// info E12 扩展包验收：真实 MCP stdio server 连接/调用/关闭（无孤儿进程）
import path from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { buildStdioTransport } from '../transport/index';
import { McpClientRuntime } from '../McpClientRuntime';
import type { McpServerConfig } from '../types';

/** 夹具服务器路径 */
const FIXTURE = path.join(__dirname, 'fixtures', 'e12StdioServer.mjs');

/** 构造直达本机 node 的 stdio 配置（跳过 Shell 环境解析） */
function buildConfig(): McpServerConfig {
  return {
    id: 'e12-stdio',
    name: 'e12-stdio',
    transport: 'stdio',
    command: process.execPath,
    args: [FIXTURE],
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
  };
}

/** 等待进程退出（轮询 pid 是否仍存活） */
async function waitForProcessGone(pid: number, timeoutMs: number): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      process.kill(pid, 0);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ESRCH') {
        return true;
      }
    }
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  return false;
}

describe('E12 真实 MCP stdio server 验收', () => {
  it('连接后列出并调用 echo 工具，关闭后子进程退出（无孤儿）', async () => {
    const config = buildConfig();
    const transport = await buildStdioTransport(config, {
      shellEnv: { ...process.env } as Record<string, string>,
      findCommand: async (command) => command,
      binaryExists: async () => false,
      binaryPath: async (name) => name,
    });
    const client = new Client(
      { name: 'e12-acceptance', version: '1.0.0' },
      { capabilities: {} },
    );
    await client.connect(transport);
    const pid = (transport as unknown as { pid?: number | null }).pid;
    expect(typeof pid).toBe('number');

    const tools = await client.listTools();
    expect(tools.tools.map((tool) => tool.name)).toContain('echo');

    const result = await client.callTool({ name: 'echo', arguments: { text: 'ok' } });
    const content = result.content as Array<{ type: string; text?: string }>;
    expect(content[0]?.text).toBe('echo:ok');

    await client.close();
    expect(await waitForProcessGone(pid as number, 5_000)).toBe(true);
  }, 20_000);
});

describe('E12 生产 MCP 运行时建连验收', () => {
  it('经 McpClientRuntime.connect 连接真实 stdio server，发现并调用 echo 工具', async () => {
    const config = { ...buildConfig(), id: 'ide.e12-runtime' };
    McpClientRuntime.registerEphemeralServer(config);
    try {
      const info = await McpClientRuntime.connect(config.id);
      expect(info.status).toBe('connected');
      expect(info.toolCount).toBe(1);
      expect(McpClientRuntime.listToolsFromCache(config.id).map((tool) => tool.name)).toContain('echo');

      const result = await McpClientRuntime.callTool(config.id, 'echo', { text: 'ok' });
      const content = result.content as Array<{ type: string; text?: string }>;
      expect(content[0]?.text).toBe('echo:ok');
    } finally {
      await McpClientRuntime.disconnect(config.id);
      await McpClientRuntime.removeEphemeralServer(config.id);
    }
    expect(McpClientRuntime.getRuntimeInfo(config.id).status).toBe('disconnected');
  }, 30_000);
});
