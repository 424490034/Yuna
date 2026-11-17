/**
 * @jest-environment node
 */
// info MCP HTTP 请求包装器单元测试
// info 覆盖请求头策略落地、CA 分发器创建与 TLS 失败可读错误

import { Agent } from 'undici';
import type { FetchLike } from '@modelcontextprotocol/sdk/shared/transport.js';
import {
  McpTlsError,
  __resetMcpCaDispatcherCache,
  createMcpCaDispatcher,
  createMcpFetch,
} from '../mcpHttpFetchCore';

// info 记录单次 fetch 调用的入参
interface FetchCall {
  url: string;
  init: RequestInit;
}

// info 构造记录型 fetch 替身
function makeRecordingFetch(): { fetchImpl: FetchLike; calls: FetchCall[] } {
  const calls: FetchCall[] = [];
  const fetchImpl: FetchLike = async (url, init) => {
    calls.push({ url: String(url), init: init ?? {} });
    return new Response('ok');
  };
  return { fetchImpl, calls };
}

// info 请求头在真实发送前完成合并
describe('createMcpFetch 请求头策略', () => {
  it('请求级协议头大小写不敏感覆盖静态头', async () => {
    const { fetchImpl, calls } = makeRecordingFetch();
    const mcpFetch = createMcpFetch({
      staticHeaders: { 'Content-Type': 'text/plain', 'X-Tenant': 'tenant' },
      authHeaders: { Authorization: 'Bearer auth' },
      fetchImpl,
    });

    await mcpFetch('http://localhost/mcp', {
      method: 'POST',
      headers: { 'CONTENT-TYPE': 'application/json', 'Mcp-Session-Id': 's-1' },
    });

    const headers = calls[0].init.headers as Record<string, string>;
    expect(headers['CONTENT-TYPE']).toBe('application/json');
    expect(headers['Content-Type']).toBeUndefined();
    expect(headers['X-Tenant']).toBe('tenant');
    expect(headers.Authorization).toBe('Bearer auth');
    expect(headers['Mcp-Session-Id']).toBe('s-1');
  });

  it('凭据头互斥只保留请求级凭据', async () => {
    const { fetchImpl, calls } = makeRecordingFetch();
    const mcpFetch = createMcpFetch({
      staticHeaders: { 'X-API-Key': 'static-key' },
      authHeaders: { Authorization: 'Bearer auth' },
      fetchImpl,
    });

    await mcpFetch('http://localhost/mcp', {
      method: 'POST',
      headers: { Authorization: 'Bearer request' },
    });

    const headers = calls[0].init.headers as Record<string, string>;
    expect(headers.Authorization).toBe('Bearer request');
    expect(headers['X-API-Key']).toBeUndefined();
  });

  it('代理凭据与目标域凭据同请求保留', async () => {
    const { fetchImpl, calls } = makeRecordingFetch();
    const mcpFetch = createMcpFetch({
      authHeaders: {
        Authorization: 'Bearer auth',
        'Proxy-Authorization': 'Basic proxy',
        'X-Api-Key': 'key-1',
      },
      fetchImpl,
    });

    await mcpFetch('http://localhost/mcp', { method: 'POST' });

    const headers = calls[0].init.headers as Record<string, string>;
    expect(headers.Authorization).toBe('Bearer auth');
    expect(headers['Proxy-Authorization']).toBe('Basic proxy');
    expect(headers['X-Api-Key']).toBeUndefined();
  });

  it('丢弃凭据头时通过回调上报头名且不携带值', async () => {
    const { fetchImpl } = makeRecordingFetch();
    const reported: string[][] = [];
    const mcpFetch = createMcpFetch({
      authHeaders: { Authorization: 'Bearer super-secret', 'X-Api-Key': 'secret-key' },
      fetchImpl,
      onDroppedCredentialHeaders: (names) => reported.push(names),
    });

    await mcpFetch('http://localhost/mcp', { method: 'POST' });
    await mcpFetch('http://localhost/mcp', { method: 'POST' });

    expect(reported).toEqual([['X-Api-Key']]);
    expect(JSON.stringify(reported)).not.toContain('secret');
  });
});

// info 锁源请求：配置头只发往服务器自身源，跨源与重定向不得转发
describe('createMcpFetch 同源头策略', () => {
  // info 同源请求正常附带配置头
  it('同源请求附带静态头与鉴权头', async () => {
    const { fetchImpl, calls } = makeRecordingFetch();
    const mcpFetch = createMcpFetch({
      staticHeaders: { 'X-Tenant': 'tenant' },
      authHeaders: { Authorization: 'Bearer auth' },
      configuredOrigin: 'https://mcp.example.com',
      fetchImpl,
    });

    await mcpFetch('https://mcp.example.com/mcp', { method: 'POST' });

    const headers = calls[0].init.headers as Record<string, string>;
    expect(headers['X-Tenant']).toBe('tenant');
    expect(headers.Authorization).toBe('Bearer auth');
  });

  // info 跨源请求（如 OAuth 令牌端点）不得携带服务器配置凭据
  it('跨源请求剥离配置头并保留请求级头', async () => {
    const { fetchImpl, calls } = makeRecordingFetch();
    const mcpFetch = createMcpFetch({
      staticHeaders: { 'X-Tenant': 'tenant' },
      authHeaders: { Authorization: 'Bearer auth' },
      configuredOrigin: 'https://mcp.example.com',
      fetchImpl,
    });

    await mcpFetch('https://auth.example.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
    });

    const headers = calls[0].init.headers as Record<string, string>;
    expect(headers.Authorization).toBeUndefined();
    expect(headers['X-Tenant']).toBeUndefined();
    expect(headers['Content-Type']).toBe('application/json');
  });

  // info 同源重定向逐跳都附带配置头
  it('同源重定向逐跳附带配置头', async () => {
    const calls: FetchCall[] = [];
    const fetchImpl: FetchLike = async (url, init) => {
      calls.push({ url: String(url), init: init ?? {} });
      if (calls.length === 1) {
        return new Response(null, {
          status: 307,
          headers: { Location: 'https://mcp.example.com/mcp-v2' },
        });
      }
      return new Response('ok');
    };
    const mcpFetch = createMcpFetch({
      authHeaders: { Authorization: 'Bearer auth' },
      configuredOrigin: 'https://mcp.example.com',
      fetchImpl,
    });

    await mcpFetch('https://mcp.example.com/mcp', { method: 'POST' });

    expect(calls).toHaveLength(2);
    for (const call of calls) {
      const headers = call.init.headers as Record<string, string>;
      expect(headers.Authorization).toBe('Bearer auth');
    }
  });

  // info 跨源重定向后的请求不得携带配置凭据
  it('跨源重定向剥离配置头', async () => {
    const calls: FetchCall[] = [];
    const fetchImpl: FetchLike = async (url, init) => {
      calls.push({ url: String(url), init: init ?? {} });
      if (calls.length === 1) {
        return new Response(null, {
          status: 307,
          headers: { Location: 'https://other.example.com/mcp' },
        });
      }
      return new Response('ok');
    };
    const mcpFetch = createMcpFetch({
      authHeaders: { Authorization: 'Bearer auth' },
      configuredOrigin: 'https://mcp.example.com',
      fetchImpl,
    });

    await mcpFetch('https://mcp.example.com/mcp', {
      method: 'POST',
      headers: { 'Mcp-Session-Id': 's-1' },
    });

    expect(calls).toHaveLength(2);
    const redirected = calls[1].init.headers as Record<string, string>;
    expect(redirected.Authorization).toBeUndefined();
    expect(redirected['Mcp-Session-Id']).toBe('s-1');
  });

  // info 非 GET 请求遇到会改方法的 302 必须拒绝，禁止静默降级为 GET
  it('锁源下非 GET 请求拒绝 302 重定向', async () => {
    const fetchImpl: FetchLike = async () =>
      new Response(null, {
        status: 302,
        headers: { Location: 'https://mcp.example.com/other' },
      });
    const mcpFetch = createMcpFetch({
      configuredOrigin: 'https://mcp.example.com',
      fetchImpl,
    });

    await expect(
      mcpFetch('https://mcp.example.com/mcp', { method: 'POST' }),
    ).rejects.toThrow(/拒绝跟随/);
  });
});

// info TLS 证书失败必须给出可读错误且不吞掉
describe('createMcpFetch TLS 失败', () => {
  it('自签证书错误转换为可读 McpTlsError', async () => {
    const calls: number[] = [];
    const fetchImpl: FetchLike = async () => {
      calls.push(1);
      const error = new Error('self-signed certificate') as Error & { code: string };
      error.code = 'DEPTH_ZERO_SELF_SIGNED_CERT';
      throw error;
    };
    const mcpFetch = createMcpFetch({ fetchImpl });

    await expect(mcpFetch('https://internal.example/mcp', {})).rejects.toBeInstanceOf(McpTlsError);
    expect(calls).toHaveLength(1);
  });

  it('错误文案包含主机与自定义 CA 提示', async () => {
    const fetchImpl: FetchLike = async () => {
      const error = new Error('unable to verify the first certificate') as Error & {
        code: string;
      };
      error.code = 'UNABLE_TO_VERIFY_LEAF_SIGNATURE';
      throw error;
    };
    const mcpFetch = createMcpFetch({ fetchImpl });

    try {
      await mcpFetch('https://internal.example:8443/mcp', {});
      throw new Error('should have thrown');
    } catch (error) {
      expect(error).toBeInstanceOf(McpTlsError);
      const message = (error as Error).message;
      expect(message).toContain('internal.example:8443');
      expect(message).toContain('TLS');
      expect(message).toContain('NODE_EXTRA_CA_CERTS');
    }
  });

  it('非 TLS 错误原样抛出', async () => {
    const original = new Error('network down');
    const fetchImpl: FetchLike = async () => {
      throw original;
    };
    const mcpFetch = createMcpFetch({ fetchImpl });
    await expect(mcpFetch('http://localhost/mcp', {})).rejects.toBe(original);
  });
});

// info 自定义 CA 转为 undici 分发器
describe('createMcpCaDispatcher', () => {
  afterEach(() => {
    __resetMcpCaDispatcherCache();
  });

  it('无自定义 CA 时不创建分发器', () => {
    expect(createMcpCaDispatcher()).toBeUndefined();
    expect(createMcpCaDispatcher([])).toBeUndefined();
  });

  it('有自定义 CA 时创建并复用 Agent 分发器', () => {
    const ca = ['-----BEGIN CERTIFICATE-----\nMIIB\n-----END CERTIFICATE-----'];
    const dispatcher = createMcpCaDispatcher(ca);
    expect(dispatcher).toBeInstanceOf(Agent);
    expect(createMcpCaDispatcher(ca)).toBe(dispatcher);
    __resetMcpCaDispatcherCache();
  });

  it('缓存超过上限时淘汰最旧分发器并关闭', () => {
    const first = createMcpCaDispatcher(['chain-0']) as Agent;
    const closeSpy = jest.spyOn(first, 'close').mockResolvedValue();
    for (let i = 1; i < 5; i++) {
      createMcpCaDispatcher([`chain-${i}`]);
    }
    expect(closeSpy).toHaveBeenCalledTimes(1);
    expect(createMcpCaDispatcher(['chain-0'])).not.toBe(first);
  });

  it('重置缓存时关闭所有分发器', () => {
    const dispatcher = createMcpCaDispatcher(['reset-ca']) as Agent;
    const closeSpy = jest.spyOn(dispatcher, 'close').mockResolvedValue();
    __resetMcpCaDispatcherCache();
    expect(closeSpy).toHaveBeenCalledTimes(1);
  });
});
