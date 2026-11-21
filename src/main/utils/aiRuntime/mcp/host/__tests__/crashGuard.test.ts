/**
 * @jest-environment node
 */
// info P8-05 崩溃保护：上游异常退出分类、重启恢复、连续失败熔断

import path from 'node:path';
import type { McpStdioSpec } from '../contract';
import { McpLink } from '../link';
import { LocalMcpHost } from '../local';
import { McpStore } from '../store';

// info 进程环境转字符串字典
function stringEnv(): Record<string, string> {
  const result: Record<string, string> = {};
  for (const key of Object.keys(process.env)) {
    const value = process.env[key];
    if (typeof value === 'string') result[key] = value;
  }
  return result;
}

// info modern 夹具 spec
function fixtureSpec(): McpStdioSpec {
  return {
    transport: 'stdio',
    command: process.execPath,
    args: [path.join(__dirname, 'fixtures', 'modernStdioServer.mjs')],
    cwd: process.cwd(),
    env: { FIXTURE: 'modern' },
    spawnEnv: { ...stringEnv(), FIXTURE: 'modern' },
    timeoutMs: 10000,
  };
}

// info 取结果文本
function textOf(result: Record<string, unknown>): string {
  const content = result.content;
  if (!Array.isArray(content)) return '';
  const first = content[0];
  if (typeof first !== 'object' || first === null) return '';
  const text = (first as { text?: unknown }).text;
  return typeof text === 'string' ? text : '';
}

// info 等待条件
async function waitFor(check: () => boolean, timeoutMs = 3000): Promise<void> {
  const startedAt = Date.now();
  while (Date.now() - startedAt < timeoutMs) {
    if (check()) return;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error('waitFor timeout');
}

describe('MCP host crash guard', () => {
  // info 崩溃后下一次请求自动重启并获得新进程
  it('崩溃后请求自动重启', async () => {
    const host = new LocalMcpHost({ store: McpStore.memory(), crashLimit: 5 });
    const spec = fixtureSpec();
    const link = await McpLink.open({
      host,
      spec,
      era: 'modern',
      name: 'modern-fixture',
      instance: 'session-a',
      idleMs: 0,
    });
    try {
      const firstPid = Number(textOf(await link.callTool('pid')));
      await expect(link.callTool('crash')).rejects.toMatchObject({ name: 'MCPTransportError' });
      await waitFor(() => link.status?.state === 'failed');
      const secondPid = Number(textOf(await link.callTool('pid')));
      expect(secondPid).not.toBe(firstPid);
      expect(link.status?.state).toBe('running');
    } finally {
      link.close();
      await host.dispose();
    }
  });

  // info 连续失败达到阈值后拒绝启动；restart 清空历史
  it('连续失败熔断，restart 后恢复', async () => {
    const host = new LocalMcpHost({
      store: McpStore.memory(),
      crashLimit: 2,
      crashWindowMs: 60000,
      crashRefusalMs: 60000,
    });
    const spec = fixtureSpec();
    const link = await McpLink.open({
      host,
      spec,
      era: 'modern',
      name: 'modern-fixture',
      instance: 'session-a',
      idleMs: 0,
    });
    try {
      await link.callTool('pid');
      await expect(link.callTool('crash')).rejects.toBeDefined();
      await waitFor(() => link.status?.state === 'failed');
      await expect(link.callTool('crash')).rejects.toBeDefined();
      await waitFor(() => link.status?.state === 'failed');

      const refused = link.callTool('pid');
      await expect(refused).rejects.toMatchObject({ name: 'MCPTransportError' });
      await expect(refused).rejects.toThrow(/暂停启动/);

      link.restart();
      await waitFor(() => link.status?.state === 'idle');
      const pid = Number(textOf(await link.callTool('pid')));
      expect(pid).toBeGreaterThan(0);
    } finally {
      link.close();
      await host.dispose();
    }
  });
});
