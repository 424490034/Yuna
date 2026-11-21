/**
 * @jest-environment node
 */
// info P8-05 生命周期：modern 空闲停止、下一次请求重启、租约释放停止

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

// info 夹具 spec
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

describe('MCP host lifecycle', () => {
  // info 空闲超过 idleMs 后停止上游；下一次请求获得新进程
  it('idle 停止后请求重启', async () => {
    const host = new LocalMcpHost({ store: McpStore.memory() });
    const spec = fixtureSpec();
    const link = await McpLink.open({
      host,
      spec,
      era: 'modern',
      name: 'modern-fixture',
      instance: 'session-a',
      idleMs: 80,
    });
    try {
      const firstPid = Number(textOf(await link.callTool('pid')));
      await waitFor(() => link.status?.state === 'idle');
      expect(link.status?.pid).toBeUndefined();
      const secondPid = Number(textOf(await link.callTool('pid')));
      expect(secondPid).not.toBe(firstPid);
    } finally {
      link.close();
      await host.dispose();
    }
  });

  // info 最后一个租约释放后 unit 立即停止
  it('释放租约停止 unit', async () => {
    const host = new LocalMcpHost({ store: McpStore.memory() });
    const spec = fixtureSpec();
    const first = await McpLink.open({
      host,
      spec,
      era: 'modern',
      name: 'modern-fixture',
      instance: 'session-a',
      idleMs: 0,
    });
    const second = await McpLink.open({
      host,
      spec,
      era: 'modern',
      name: 'modern-fixture',
      instance: 'session-b',
      idleMs: 0,
    });
    const pid = Number(textOf(await first.callTool('pid')));
    expect(Number(textOf(await second.callTool('pid')))).toBe(pid);

    first.close();
    // info 仍有一个租约，进程保持
    expect(Number(textOf(await second.callTool('pid')))).toBe(pid);
    second.close();

    await waitFor(() => {
      try {
        process.kill(pid, 0);
        return false;
      } catch {
        return true;
      }
    });
    await host.dispose();
  });
});
