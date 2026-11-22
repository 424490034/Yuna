/**
 * @jest-environment node
 */
// info P2-02 远程 MCP 真实链路：连接、授权头、工具列表与共享缓存
// info 上游是本地真实 HTTP server，不是 mock

import { McpLink } from '../link';
import { LocalMcpHost } from '../local';
import { McpStore } from '../store';
import type { McpRemoteSpec } from '../contract';
import { startRemoteMcpServer } from './helpers/remoteMcpServer';

// info 构造 http spec
function httpSpec(url: string, headers: Record<string, string> = {}): McpRemoteSpec {
  return { transport: 'http', url, headers, timeoutMs: 5000, requestIdFormat: 'number' };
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

describe('MCP host remote Streamable HTTP', () => {
  // info 带授权头的真实远程连接
  it('连接、发现工具并在授权头下调用', async () => {
    const server = await startRemoteMcpServer({ mode: 'modern', token: 'remote-secret' });
    const host = new LocalMcpHost({ store: McpStore.memory() });
    const spec = httpSpec(server.url, { Authorization: 'Bearer remote-secret' });
    const link = await McpLink.open({
      host,
      spec,
      era: 'modern',
      name: 'remote-fixture',
      instance: 'session-a',
      idleMs: 0,
    });
    try {
      expect(await host.resolve(spec)).toEqual({ era: 'modern' });
      const tools = await link.listTools();
      expect((tools.tools as unknown[]).length).toBe(4);
      expect(textOf(await link.callTool('echo'))).toBe('echo-ok');
      expect(server.stats.authFailures).toBe(0);
    } finally {
      link.close();
      await host.dispose();
      await server.close();
    }
  });

  // info 缺少授权头时归为无法重试的鉴权失败
  it('缺少授权头返回 401 且不可重试', async () => {
    const server = await startRemoteMcpServer({ mode: 'modern', token: 'remote-secret' });
    const host = new LocalMcpHost({ store: McpStore.memory() });
    const spec = httpSpec(server.url);
    try {
      let failure: { failure?: unknown; code?: unknown; retryable?: unknown; data?: unknown } | undefined;
      try {
        await host.resolve(spec);
      } catch (error) {
        failure = error as typeof failure;
      }
      expect(failure).toMatchObject({ failure: 'http_status', code: 401, retryable: false });
      // info OAuth 挑战随错误透出，供会话发起授权
      const challenge = JSON.parse(String(failure?.data)) as { wwwAuthenticate?: string };
      expect(challenge.wwwAuthenticate).toContain('Bearer realm="fixture"');
      expect(server.stats.authFailures).toBeGreaterThan(0);
    } finally {
      await host.dispose();
      await server.close();
    }
  });

  // info 两个会话共享同一上游与缓存
  it('两会话共享同一远程上游缓存', async () => {
    const server = await startRemoteMcpServer({ mode: 'modern' });
    const host = new LocalMcpHost({ store: McpStore.memory() });
    const spec = httpSpec(server.url);
    const linkA = await McpLink.open({
      host,
      spec,
      era: 'modern',
      name: 'remote-fixture',
      instance: 'session-a',
      idleMs: 0,
    });
    const linkB = await McpLink.open({
      host,
      spec,
      era: 'modern',
      name: 'remote-fixture',
      instance: 'session-b',
      idleMs: 0,
    });
    try {
      const toolsA = await linkA.listTools();
      const toolsB = await linkB.listTools();
      expect((toolsA.tools as unknown[]).length).toBe(4);
      expect((toolsB.tools as unknown[]).length).toBe(4);
      // info 第二个会话的列表应从共享 store 命中
      expect(server.stats.list).toBe(1);
      expect(textOf(await linkA.callTool('echo'))).toBe('echo-ok');
      expect(textOf(await linkB.callTool('echo'))).toBe('echo-ok');
    } finally {
      linkA.close();
      linkB.close();
      await host.dispose();
      await server.close();
    }
  });
});
