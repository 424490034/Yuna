/**
 * @jest-environment node
 */
// info P8-05 modern 真实链路：连接、工具发现、调用、两会话共享同一上游、缓存与列表变更
// info 上游是真实 node 子进程，不是 mock

import path from 'node:path';
import { LocalMcpHost } from '../local';
import { McpLink } from '../link';
import { McpStore } from '../store';
import type { McpStdioSpec } from '../contract';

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
    requestIdFormat: 'number',
  };
}

// info 从 callTool 结果取文本
function textOf(result: Record<string, unknown>): string {
  const content = result.content;
  if (!Array.isArray(content)) return '';
  const first = content[0];
  if (typeof first !== 'object' || first === null) return '';
  const text = (first as { text?: unknown }).text;
  return typeof text === 'string' ? text : '';
}

// info 等待条件成立
async function waitFor(check: () => boolean, timeoutMs = 3000): Promise<void> {
  const startedAt = Date.now();
  while (Date.now() - startedAt < timeoutMs) {
    if (check()) return;
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  throw new Error('waitFor timeout');
}

// info 进程是否仍存活
function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

describe('MCP host modern link', () => {
  // info 两个会话共享同一 modern 上游，工具列表与调用都走同一进程
  it('两会话共享同一 modern 上游与缓存', async () => {
    const host = new LocalMcpHost({ store: McpStore.memory() });
    const spec = fixtureSpec();
    const resolved = await host.resolve(spec);
    expect(resolved.era).toBe('modern');

    const linkA = await McpLink.open({
      host,
      spec,
      era: 'modern',
      name: 'modern-fixture',
      instance: 'session-a',
      idleMs: 0,
    });
    const linkB = await McpLink.open({
      host,
      spec,
      era: 'modern',
      name: 'modern-fixture',
      instance: 'session-b',
      idleMs: 0,
    });

    try {
      const toolsA = await linkA.listTools();
      expect(Array.isArray(toolsA.tools)).toBe(true);
      expect((toolsA.tools as unknown[]).length).toBe(7);

      // info linkB 的 tools/list 来自共享 store，上游 list 计数应仍为 1
      const toolsB = await linkB.listTools();
      expect((toolsB.tools as unknown[]).length).toBe(7);

      const statsA = JSON.parse(textOf(await linkA.callTool('stats'))) as {
        pid: number;
        list: number;
        call: number;
      };
      const statsB = JSON.parse(textOf(await linkB.callTool('stats'))) as {
        pid: number;
        list: number;
        call: number;
      };
      expect(statsA.pid).toBe(statsB.pid);
      expect(statsA.list).toBe(1);
      expect(statsB.call).toBe(statsA.call + 1);
      expect(linkA.status?.state).toBe('running');
      expect(linkB.status?.pid).toBe(linkA.status?.pid);
    } finally {
      linkA.close();
      linkB.close();
      await host.dispose();
    }
  });

  // info 列表变更通知使共享缓存失效
  it('tools/list_changed 失效共享缓存', async () => {
    const host = new LocalMcpHost({ store: McpStore.memory() });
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
      await link.listTools();
      // info 等 host 自己的订阅建立
      await waitFor(() => link.status?.state === 'running');
      await new Promise((resolve) => setTimeout(resolve, 100));
      await link.callTool('notify');
      await new Promise((resolve) => setTimeout(resolve, 100));
      await link.listTools();
      const stats = JSON.parse(textOf(await link.callTool('stats'))) as { list: number };
      expect(stats.list).toBe(2);
    } finally {
      link.close();
      await host.dispose();
    }
  });

  // info 关闭后子进程不遗留
  it('释放租约与 dispose 停止子进程', async () => {
    const host = new LocalMcpHost({ store: McpStore.memory() });
    const spec = fixtureSpec();
    const link = await McpLink.open({
      host,
      spec,
      era: 'modern',
      name: 'modern-fixture',
      instance: 'session-a',
      idleMs: 0,
    });
    const pid = Number(textOf(await link.callTool('pid')));
    expect(pid).toBeGreaterThan(0);
    expect(isAlive(pid)).toBe(true);
    link.close();
    await waitFor(() => !isAlive(pid));
    await host.dispose();
  });
});
