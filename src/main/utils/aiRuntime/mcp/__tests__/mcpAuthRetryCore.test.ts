/**
 * @jest-environment node
 */
// info mcpAuthRetryCore 单测：401 判定 / WWW-Authenticate challenge 提取 / 重试决策

import {
  isMcpUnauthorizedError,
  getMcpAuthChallenge,
  shouldRetryAfterAuthError,
} from '../mcpAuthRetryCore';

describe('isMcpUnauthorizedError', () => {
  it('UnauthorizedError 名称命中', () => {
    const err = new Error('auth failed');
    err.name = 'UnauthorizedError';
    expect(isMcpUnauthorizedError(err)).toBe(true);
  });

  it('消息含 Unauthorized / 401 / -32000 命中', () => {
    expect(isMcpUnauthorizedError(new Error('HTTP 401 Unauthorized'))).toBe(true);
    expect(isMcpUnauthorizedError(new Error('McpError: -32000 server error'))).toBe(true);
  });

  it('非授权错误不命中', () => {
    expect(isMcpUnauthorizedError(new Error('connection refused'))).toBe(false);
    expect(isMcpUnauthorizedError(null)).toBe(false);
    expect(isMcpUnauthorizedError(undefined)).toBe(false);
  });
});

describe('getMcpAuthChallenge', () => {
  it('isError 结果携带 _meta challenge 时提取', () => {
    expect(
      getMcpAuthChallenge({
        isError: true,
        _meta: { 'mcp/www_authenticate': ['Bearer realm="x"'] },
      }),
    ).toEqual({ wwwAuthenticate: ['Bearer realm="x"'] });
  });

  it('非 isError / 无 _meta / 空数组均返回 undefined', () => {
    expect(getMcpAuthChallenge({ isError: false, _meta: { 'mcp/www_authenticate': ['x'] } })).toBeUndefined();
    expect(getMcpAuthChallenge({ isError: true })).toBeUndefined();
    expect(getMcpAuthChallenge({ isError: true, _meta: { 'mcp/www_authenticate': [] } })).toBeUndefined();
    expect(getMcpAuthChallenge(null)).toBeUndefined();
  });
});

describe('shouldRetryAfterAuthError', () => {
  it('首次（retryCount=0）重试；重试后再失败不循环', () => {
    expect(shouldRetryAfterAuthError(0)).toBe(true);
    expect(shouldRetryAfterAuthError(1)).toBe(false);
  });
});
