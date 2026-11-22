/**
 * @jest-environment node
 */
// info OAuth 刷新失败分类、鉴权状态、身份轮换与凭据脱敏

import type { McpRemoteSpec } from '../host/contract';
import { MCPTransportError } from '../host/errors';
import {
  classifyMcpOAuthRefreshFailure,
  didMcpAuthIdentityRotate,
  extractMcpAuthStatus,
  isMcpAuthFailureStatus,
  sanitizeMcpOAuthDiagnostic,
  shouldClearMcpOAuthTokens,
  withMcpAccessToken,
} from '../mcpOAuthFailureCore';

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

// info 带状态码的错误
function httpError(message: string, status: number): Error {
  const error = new Error(message);
  (error as Error & { status: number }).status = status;
  return error;
}

describe('sanitizeMcpOAuthDiagnostic', () => {
  it('脱敏 Bearer 与 Basic 凭据', () => {
    const text = sanitizeMcpOAuthDiagnostic(
      'Authorization: Bearer access-123; Authorization: Basic dXNlcjpwYXNz',
    );
    expect(text).not.toContain('access-123');
    expect(text).not.toContain('dXNlcjpwYXNz');
    expect(text).toContain('[redacted]');
  });

  it('脱敏 JSON token 与 client_secret', () => {
    const text = sanitizeMcpOAuthDiagnostic(
      '{"error":"invalid_grant","access_token":"a-1","refresh_token":"r-1","client_secret":"c-1"}',
    );
    expect(text).not.toContain('a-1');
    expect(text).not.toContain('r-1');
    expect(text).not.toContain('c-1');
    expect(text).toContain('invalid_grant');
  });

  it('脱敏查询串与键值凭据', () => {
    const text = sanitizeMcpOAuthDiagnostic(
      'refresh_token=r-2&client_secret=c-2 at https://auth.example.test/token?code=code-2&state=state-2',
    );
    expect(text).not.toContain('r-2');
    expect(text).not.toContain('c-2');
    expect(text).not.toContain('code-2');
    expect(text).not.toContain('state-2');
  });
});

describe('classifyMcpOAuthRefreshFailure', () => {
  it('invalid_grant / invalid_token / revoked 视为凭据失效', () => {
    expect(classifyMcpOAuthRefreshFailure(new Error('invalid_grant')).kind).toBe('definitive');
    expect(classifyMcpOAuthRefreshFailure(new Error('invalid_token')).kind).toBe('definitive');
    expect(classifyMcpOAuthRefreshFailure(new Error('refresh token revoked')).kind).toBe('definitive');
    expect(classifyMcpOAuthRefreshFailure(new Error('refresh_token expired')).kind).toBe('definitive');
  });

  it('token 端点 401/403 视为凭据失效', () => {
    const unauthorized = classifyMcpOAuthRefreshFailure(httpError('token rejected', 401));
    const forbidden = classifyMcpOAuthRefreshFailure(httpError('token rejected', 403));
    expect(unauthorized).toMatchObject({ kind: 'definitive', retryable: false, status: 401 });
    expect(forbidden).toMatchObject({ kind: 'definitive', retryable: false, status: 403 });
  });

  it('错误文本中的 401/403 同样视为凭据失效', () => {
    expect(classifyMcpOAuthRefreshFailure(new Error('MCP OAuth refresh failed: 401 Unauthorized'))).toMatchObject({
      kind: 'definitive',
      status: 401,
    });
    expect(classifyMcpOAuthRefreshFailure(new Error('MCP OAuth refresh failed: HTTP 403'))).toMatchObject({
      kind: 'definitive',
      status: 403,
    });
  });

  it('网络、限流与服务端瞬态视为暂时失败', () => {
    expect(classifyMcpOAuthRefreshFailure(new Error('fetch failed ECONNREFUSED')).kind).toBe('transient');
    expect(classifyMcpOAuthRefreshFailure(new Error('request timeout')).kind).toBe('transient');
    expect(classifyMcpOAuthRefreshFailure(httpError('too many requests', 429))).toMatchObject({
      kind: 'transient',
      retryable: true,
    });
    expect(classifyMcpOAuthRefreshFailure(httpError('bad gateway', 502)).kind).toBe('transient');
  });

  it('未知失败按暂时失败处理并脱敏原文', () => {
    const failure = classifyMcpOAuthRefreshFailure(
      new Error('unexpected response refresh_token=secret-refresh'),
    );
    expect(failure.kind).toBe('transient');
    expect(failure.reason).not.toContain('secret-refresh');
  });

  it('取消与静默交互要求单独分类', () => {
    const abort = new Error('aborted');
    abort.name = 'AbortError';
    expect(classifyMcpOAuthRefreshFailure(abort).kind).toBe('cancelled');
    expect(
      classifyMcpOAuthRefreshFailure(new Error('silent OAuth provider requires interactive authorization'))
        .kind,
    ).toBe('interaction-required');
  });
});

describe('鉴权状态与清理策略', () => {
  it('从错误字段与文本提取 401/403', () => {
    expect(extractMcpAuthStatus(httpError('denied', 403))).toBe(403);
    expect(extractMcpAuthStatus(new Error('HTTP 401 Unauthorized'))).toBe(401);
    expect(extractMcpAuthStatus(new Error('Forbidden'))).toBe(403);
    expect(extractMcpAuthStatus(new Error('connection refused'))).toBeUndefined();
  });

  it('复用 host 远程错误的 401/403 状态码', () => {
    const error = new MCPTransportError({
      transport: 'http',
      stage: 'receive',
      failure: 'http_status',
      message: 'HTTP 403: forbidden',
      retryable: false,
      code: 403,
    });
    expect(extractMcpAuthStatus(error)).toBe(403);
    expect(isMcpAuthFailureStatus(extractMcpAuthStatus(error))).toBe(true);
  });

  it('仅 401/403 需要刷新', () => {
    expect(isMcpAuthFailureStatus(401)).toBe(true);
    expect(isMcpAuthFailureStatus(403)).toBe(true);
    expect(isMcpAuthFailureStatus(404)).toBe(false);
    expect(isMcpAuthFailureStatus(undefined)).toBe(false);
  });

  it('仅凭据失效或无刷新令牌的 401 清理 token', () => {
    const definitive = classifyMcpOAuthRefreshFailure(new Error('invalid_grant'));
    const transient = classifyMcpOAuthRefreshFailure(new Error('fetch failed'));
    const interaction = classifyMcpOAuthRefreshFailure(
      new Error('silent OAuth provider requires interactive authorization'),
    );
    expect(shouldClearMcpOAuthTokens(definitive, 401)).toBe(true);
    expect(shouldClearMcpOAuthTokens(transient, 401)).toBe(false);
    expect(shouldClearMcpOAuthTokens(interaction, 401)).toBe(true);
    expect(shouldClearMcpOAuthTokens(interaction, 403)).toBe(false);
  });
});

describe('身份轮换判定', () => {
  it('仅附录凭据变化、公共身份不变时视为新身份', () => {
    const before = remoteSpec('access-0');
    const after = withMcpAccessToken(before, 'access-1');
    expect(didMcpAuthIdentityRotate(before, after)).toBe(true);
    expect(didMcpAuthIdentityRotate(before, before)).toBe(false);
  });

  it('server 地址变化不属于 token 轮换', () => {
    const before = remoteSpec('access-0');
    const moved = withMcpAccessToken(remoteSpec('access-1', 'https://other.example.test/mcp'), 'access-1');
    expect(didMcpAuthIdentityRotate(before, moved)).toBe(false);
  });
});
