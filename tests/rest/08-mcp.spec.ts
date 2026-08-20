/**
 * MCP 管理面 + 真实外部服务器（本地内嵌 echo server）测试
 *
 * - list / add-server（指向本地 echo server）/ connect / list-tools / abort-tool
 * - builtin 系列只读枚举
 * - remove 清理
 */

import { join } from 'node:path';
import { resolveServerPort } from './helpers/serverEnv';
import { postApi } from './helpers/http';

// 本地内嵌 echo server 脚本绝对路径（供 add-server 的 command/args 使用）
const ECHO_SERVER = join(
  process.cwd(),
  'tests',
  'rest',
  'helpers',
  'mcpEchoServer.mjs',
);

describe('MCP /mcp', () => {
  let port: number | null = null;
  let serviceDown = false;
  const serverId = `test-echo-${Date.now()}`;
  let addedServerId = '';

  beforeAll(async () => {
    port = await resolveServerPort();
    serviceDown = port === null;
    if (serviceDown) {
      console.warn(
        '[08] nodeServer 不可用，MCP 测试整组跳过。请启动应用后重试。',
      );
    }
  }, 130_000);

  afterAll(async () => {
    if (serviceDown || port === null || !addedServerId) {
      return;
    }
    // 清理测试服务器
    await postApi(port, '/mcp/remove-server', { serverId: addedServerId }, 15_000);
  }, 60_000);

  it('list-servers 返回服务器列表结构', async () => {
    if (serviceDown || port === null) {
      return;
    }
    const { status, data } = await postApi(port, '/mcp/list-servers', {}, 15_000);
    expect(status).toBe(200);
    // 返回结构为 { data: { servers: McpServerConfig[], runtimes: Record<serverId, info> } }
    const list = (data as { data?: { servers?: unknown[]; runtimes?: unknown } })?.data;
    expect(Array.isArray(list?.servers)).toBe(true);
    expect(typeof list?.runtimes).toBe('object');
  }, 20_000);

  it('add-server 注册本地 echo server 成功', async () => {
    if (serviceDown || port === null) {
      return;
    }
    const { status, data } = await postApi(port, '/mcp/add-server', {
      name: serverId,
      transport: 'stdio',
      command: process.execPath,
      args: [ECHO_SERVER],
      autoStart: false,
      autoApproveTools: [],
      disabledTools: [],
      disabledAutoApproveTools: [],
      isTrusted: true,
      isActive: true,
      shareWithOpenclaw: false,
    }, 20_000);
    expect(status).toBe(200);
    const id = (data as { data?: { serverId?: string } })?.data?.serverId
      ?? serverId;
    addedServerId = String(id);
    expect(addedServerId).toBeTruthy();
  }, 30_000);

  it('connect echo server 成功', async () => {
    if (serviceDown || port === null || !addedServerId) {
      return;
    }
    const { status } = await postApi(port, '/mcp/connect', {
      serverId: addedServerId,
    }, 30_000);
    expect(status).toBe(200);
  }, 40_000);

  it('list-tools 返回包含 echo 工具', async () => {
    if (serviceDown || port === null || !addedServerId) {
      return;
    }
    // 连接后工具列表异步加载，轮询等待 echo 工具就绪（最多约 30s）
    let toolsText = '';
    for (let i = 0; i < 10; i++) {
      const { status, data } = await postApi(port, '/mcp/list-tools', {
        serverId: addedServerId,
      }, 30_000);
      expect(status).toBe(200);
      toolsText = JSON.stringify(data);
      if (toolsText.includes('echo')) {
        break;
      }
      await new Promise((resolve) => setTimeout(resolve, 2000));
    }
    expect(toolsText).toContain('echo');
  }, 60_000);

  it('abort-tool 未知调用幂等返回结构', async () => {
    if (serviceDown || port === null || !addedServerId) {
      return;
    }
    const { status, data } = await postApi(port, '/mcp/abort-tool', {
      serverId: addedServerId,
    }, 15_000);
    expect(status).toBeLessThan(500);
    expect(typeof data).toBe('object');
  }, 20_000);

  it('builtin-list-settings 返回结构', async () => {
    if (serviceDown || port === null) {
      return;
    }
    const { status, data } = await postApi(port, '/mcp/builtin-list-settings', {}, 15_000);
    expect(status).toBe(200);
    expect(typeof data).toBe('object');
  }, 20_000);

  it('disconnect echo server 成功', async () => {
    if (serviceDown || port === null || !addedServerId) {
      return;
    }
    const { status } = await postApi(port, '/mcp/disconnect', {
      serverId: addedServerId,
    }, 20_000);
    expect(status).toBe(200);
  }, 30_000);
});
