/**
 * @jest-environment node
 */
// info P2-02 远程 MCP 失败分类、重连与旧版 SSE：全部通过本地真实 HTTP server 验证

import { McpLink } from '../link';
import { LocalMcpHost } from '../local';
import { McpStore } from '../store';
import type { McpRemoteSpec } from '../contract';
import { startRemoteMcpServer } from './helpers/remoteMcpServer';

// info 构造 http spec
function httpSpec(url: string, headers: Record<string, string> = {}): McpRemoteSpec {
  return { transport: 'http', url, headers, timeoutMs: 5000, requestIdFormat: 'number' };
}

// info 构造 sse spec
function sseSpec(url: string, headers: Record<string, string> = {}): McpRemoteSpec {
  return { transport: 'sse', url, headers, timeoutMs: 5000, requestIdFormat: 'number' };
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

// info 打开 modern link
function openLink(host: LocalMcpHost, spec: McpRemoteSpec, era: 'modern' | 'legacy', instance: string) {
  return McpLink.open({ host, spec, era, name: 'remote-fixture', instance, idleMs: 0 });
}

describe('MCP host remote 失败分类与重连', () => {
  // info 503 可重试、非法 JSON 不可重试，随后恢复
  it('区分可重试状态与解码失败', async () => {
    const server = await startRemoteMcpServer({ mode: 'modern' });
    const host = new LocalMcpHost({ store: McpStore.memory() });
    const spec = httpSpec(server.url);
    const link = await openLink(host, spec, 'modern', 'session-a');
    try {
      server.failNext('tools/call', 503);
      await expect(link.callTool('echo')).rejects.toMatchObject({
        failure: 'http_status',
        code: 503,
        retryable: true,
      });
      server.malformedNext();
      await expect(link.callTool('echo')).rejects.toMatchObject({
        failure: 'malformed_response',
        retryable: false,
      });
      expect(textOf(await link.callTool('echo'))).toBe('echo-ok');
    } finally {
      link.close();
      await host.dispose();
      await server.close();
    }
  });

  // info 连接被拒绝归为可重试建连失败
  it('连接被拒绝归为 connect 且可重试', async () => {
    const server = await startRemoteMcpServer({ mode: 'modern' });
    const url = server.url;
    await server.close();
    const host = new LocalMcpHost({ store: McpStore.memory() });
    try {
      await expect(host.resolve(httpSpec(url))).rejects.toMatchObject({
        failure: 'connect',
        retryable: true,
      });
    } finally {
      await host.dispose();
    }
  });

  // info legacy Streamable HTTP 回退、initialize 会话与 restart 重连
  it('legacy HTTP 回退后在 restart 时重建会话', async () => {
    const server = await startRemoteMcpServer({ mode: 'legacy-http' });
    const host = new LocalMcpHost({ store: McpStore.memory() });
    const spec = httpSpec(server.url);
    const link = await openLink(host, spec, 'legacy', 'session-a');
    try {
      expect((await host.resolve(spec)).era).toBe('legacy');
      const tools = await link.listTools();
      expect((tools.tools as unknown[]).length).toBe(4);
      expect(textOf(await link.callTool('echo'))).toBe('echo-ok');
      const before = server.stats.initialize;
      link.restart();
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect(textOf(await link.callTool('echo'))).toBe('echo-ok');
      expect(server.stats.initialize).toBeGreaterThan(before);
    } finally {
      link.close();
      await host.dispose();
      await server.close();
    }
  });

  // info 旧版 HTTP+SSE 真实连接与调用
  it('legacy SSE 建立 GET 流并完成调用', async () => {
    const server = await startRemoteMcpServer({ mode: 'legacy-sse', token: 'sse-secret' });
    const host = new LocalMcpHost({ store: McpStore.memory() });
    const spec = sseSpec(server.url, { Authorization: 'Bearer sse-secret' });
    try {
      expect((await host.resolve(spec)).era).toBe('legacy');
      const link = await openLink(host, spec, 'legacy', 'session-a');
      try {
        const tools = await link.listTools();
        expect((tools.tools as unknown[]).length).toBe(4);
        expect(textOf(await link.callTool('echo'))).toBe('echo-ok');
        expect(server.stats.initialize).toBeGreaterThanOrEqual(2);
      } finally {
        link.close();
      }
    } finally {
      await host.dispose();
      await server.close();
    }
  });

  // info SSE 流断开后 host 标记失败，restart 后恢复
  it('SSE 流断开后 restart 重建上游', async () => {
    const server = await startRemoteMcpServer({ mode: 'legacy-sse' });
    const host = new LocalMcpHost({ store: McpStore.memory() });
    const spec = sseSpec(server.url);
    const link = await openLink(host, spec, 'legacy', 'session-a');
    try {
      await link.listTools();
      server.dropStreams();
      await waitFor(() => link.status?.state === 'failed');
      link.restart();
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect(textOf(await link.callTool('echo'))).toBe('echo-ok');
    } finally {
      link.close();
      await host.dispose();
      await server.close();
    }
  });
});
