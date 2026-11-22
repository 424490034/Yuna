/**
 * @jest-environment node
 */
// info 会话层 OAuth 刷新、401/403 重新附加与失败分支编排

import type { McpRemoteSpec } from '../host/contract';
import { runMcpOAuthSessionRefresh } from '../mcpOAuthSessionCore';

// info 构造远程 spec
function remoteSpec(accessToken?: string, url = 'https://mcp.example.test/mcp'): McpRemoteSpec {
  return {
    transport: 'http',
    url,
    headers: accessToken === undefined ? {} : { Authorization: `Bearer ${accessToken}` },
    timeoutMs: 5000,
    requestIdFormat: 'number',
  };
}

// info 记录依赖调用顺序
interface Recorder {
  // info 调用序列
  events: string[];
  // info 刷新实现
  refresh: () => Promise<void>;
  // info 清理实现
  clearTokens: () => Promise<void>;
  // info 断开实现
  detach: () => Promise<void>;
  // info 重新附加实现
  attach: () => Promise<boolean>;
}

// info 构造成功依赖
function recorder(overrides: Partial<Recorder> = {}): Recorder {
  const base: Recorder = {
    events: [],
    refresh: async () => {
      base.events.push('refresh');
    },
    clearTokens: async () => {
      base.events.push('clear');
    },
    detach: async () => {
      base.events.push('detach');
    },
    attach: async () => {
      base.events.push('attach');
      return true;
    },
  };
  return { ...base, ...overrides };
}

describe('runMcpOAuthSessionRefresh', () => {
  it('刷新成功后断开旧身份并重新附加', async () => {
    const deps = recorder();
    const result = await runMcpOAuthSessionRefresh({
      status: 401,
      hasRefreshToken: true,
      refresh: deps.refresh,
      clearTokens: deps.clearTokens,
      detach: deps.detach,
      attach: deps.attach,
      identityBefore: remoteSpec('access-0'),
      identityAfter: () => remoteSpec('access-1'),
    });
    expect(deps.events).toEqual(['refresh', 'detach', 'attach']);
    expect(result).toMatchObject({
      ok: true,
      action: 'refresh-reattach',
      refreshed: true,
      identityRotated: true,
    });
  });

  it('暂时失败时保留 token、断开后以原身份重试一次', async () => {
    const deps = recorder({
      refresh: async () => {
        throw new Error('fetch failed ECONNREFUSED');
      },
    });
    const result = await runMcpOAuthSessionRefresh({
      status: 403,
      hasRefreshToken: true,
      refresh: deps.refresh,
      clearTokens: deps.clearTokens,
      detach: deps.detach,
      attach: deps.attach,
    });
    expect(deps.events).toEqual(['detach', 'attach']);
    expect(result).toMatchObject({ ok: true, action: 'reattach-existing', refreshed: false });
    expect(result.failure?.kind).toBe('transient');
  });

  it('凭据失效时清理 token、断开旧连接且不重放', async () => {
    const deps = recorder({
      refresh: async () => {
        throw new Error('invalid_grant refresh_token=secret-refresh');
      },
    });
    const result = await runMcpOAuthSessionRefresh({
      status: 401,
      hasRefreshToken: true,
      refresh: deps.refresh,
      clearTokens: deps.clearTokens,
      detach: deps.detach,
      attach: deps.attach,
    });
    expect(deps.events).toEqual(['clear', 'detach']);
    expect(result).toMatchObject({ ok: false, action: 'clear-fail', refreshed: false });
    expect(result.reason).not.toContain('secret-refresh');
  });

  it('无 refresh_token 时跳过刷新，403 不清理也不重连', async () => {
    const deps = recorder();
    const result = await runMcpOAuthSessionRefresh({
      status: 403,
      hasRefreshToken: false,
      refresh: deps.refresh,
      clearTokens: deps.clearTokens,
      detach: deps.detach,
      attach: deps.attach,
    });
    expect(deps.events).toEqual([]);
    expect(result).toMatchObject({ ok: false, action: 'skip', refreshed: false });
  });

  it('无 refresh_token 的 401 清理旧 token 并断开', async () => {
    const deps = recorder();
    const result = await runMcpOAuthSessionRefresh({
      status: 401,
      hasRefreshToken: false,
      refresh: deps.refresh,
      clearTokens: deps.clearTokens,
      detach: deps.detach,
      attach: deps.attach,
    });
    expect(deps.events).toEqual(['clear', 'detach']);
    expect(result).toMatchObject({ ok: false, action: 'clear-fail' });
  });

  it('调用方取消时不触碰连接与凭据', async () => {
    const deps = recorder();
    const controller = new AbortController();
    controller.abort();
    const result = await runMcpOAuthSessionRefresh({
      status: 401,
      hasRefreshToken: true,
      signal: controller.signal,
      refresh: deps.refresh,
      clearTokens: deps.clearTokens,
      detach: deps.detach,
      attach: deps.attach,
    });
    expect(deps.events).toEqual([]);
    expect(result.action).toBe('cancelled');
  });

  it('刷新成功但重新附加失败时明确失败', async () => {
    const deps = recorder({
      attach: async () => {
        deps.events.push('attach');
        return false;
      },
    });
    const result = await runMcpOAuthSessionRefresh({
      status: 401,
      hasRefreshToken: true,
      refresh: deps.refresh,
      clearTokens: deps.clearTokens,
      detach: deps.detach,
      attach: deps.attach,
    });
    expect(result).toMatchObject({ ok: false, action: 'refresh-reattach', refreshed: true });
  });
});
