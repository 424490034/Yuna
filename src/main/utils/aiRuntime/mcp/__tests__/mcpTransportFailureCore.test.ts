/**
 * @jest-environment node
 */
// info mcpTransportFailureCore 单测：连接阶段失败分类、DNS/socket-open 可重试判定

import {
  classifyMcpTransportFailure,
  isRetryableMcpConnectFailure,
} from '../mcpTransportFailureCore';

// info 构造带 code 的错误
function makeCodedError(code: string, message = code): Error & { code: string } {
  const err = new Error(message) as Error & { code: string };
  err.code = code;
  return err;
}

describe('classifyMcpTransportFailure 失败分类', () => {
  it('ENOTFOUND 归为 connect 且可重试', () => {
    const result = classifyMcpTransportFailure(makeCodedError('ENOTFOUND'), 'connect');
    expect(result.kind).toBe('connect');
    expect(result.retryable).toBe(true);
    expect(result.code).toBe('ENOTFOUND');
  });

  it('EAI_AGAIN 归为 connect 且可重试', () => {
    const result = classifyMcpTransportFailure(makeCodedError('EAI_AGAIN'), 'connect');
    expect(result.kind).toBe('connect');
    expect(result.retryable).toBe(true);
  });

  it('FailedToOpenSocket 文案归为 connect 且可重试', () => {
    const result = classifyMcpTransportFailure(
      new Error('Failed to open socket to server'),
      'connect',
    );
    expect(result.kind).toBe('connect');
    expect(result.retryable).toBe(true);
  });

  it('ECONNREFUSED 归为 connect 且可重试', () => {
    const result = classifyMcpTransportFailure(makeCodedError('ECONNREFUSED'), 'connect');
    expect(result.kind).toBe('connect');
    expect(result.retryable).toBe(true);
  });

  it('ENETUNREACH/EHOSTUNREACH 归为 connect 且可重试', () => {
    expect(classifyMcpTransportFailure(makeCodedError('ENETUNREACH'), 'connect').kind).toBe('connect');
    expect(classifyMcpTransportFailure(makeCodedError('EHOSTUNREACH'), 'connect').kind).toBe('connect');
  });

  it('嵌套 cause 中的 ENOTFOUND 仍可识别', () => {
    const cause = makeCodedError('ENOTFOUND');
    const err = new Error('fetch failed', { cause });
    const result = classifyMcpTransportFailure(err, 'connect');
    expect(result.kind).toBe('connect');
    expect(result.retryable).toBe(true);
  });

  it('ECONNRESET 归为 reset 且可重试', () => {
    const result = classifyMcpTransportFailure(makeCodedError('ECONNRESET'), 'send');
    expect(result.kind).toBe('reset');
    expect(result.retryable).toBe(true);
  });

  it('EPIPE 与 socket hang up 归为 eof 且可重试', () => {
    expect(classifyMcpTransportFailure(makeCodedError('EPIPE'), 'send').kind).toBe('eof');
    expect(classifyMcpTransportFailure(new Error('socket hang up'), 'send').kind).toBe('eof');
    expect(classifyMcpTransportFailure(new Error('Transport closed'), 'send').kind).toBe('eof');
  });

  it('超时归为 timeout 且不可重试', () => {
    const result = classifyMcpTransportFailure(new Error('Request timeout after 1000ms'), 'receive');
    expect(result.kind).toBe('timeout');
    expect(result.retryable).toBe(false);
  });

  it('主动取消归为 aborted 且不可重试', () => {
    const err = new Error('The operation was aborted');
    err.name = 'AbortError';
    const result = classifyMcpTransportFailure(err, 'connect');
    expect(result.kind).toBe('aborted');
    expect(result.retryable).toBe(false);
  });

  it('ECONNABORTED 优先归为 reset（Windows 文案含 aborted 不误判主动取消）', () => {
    const err = makeCodedError('ECONNABORTED', 'A connection was aborted by the software');
    const result = classifyMcpTransportFailure(err, 'send');
    expect(result.kind).toBe('reset');
    expect(result.retryable).toBe(true);
  });

  it('ECONNRESET 叠加 aborted 文案仍归 reset', () => {
    const err = makeCodedError('ECONNRESET', 'socket aborted / connection reset by peer');
    const result = classifyMcpTransportFailure(err, 'send');
    expect(result.kind).toBe('reset');
    expect(result.retryable).toBe(true);
  });

  it('EPIPE 叠加 aborted 文案仍归 eof', () => {
    const err = makeCodedError('EPIPE', 'write pipe aborted');
    expect(classifyMcpTransportFailure(err, 'send').kind).toBe('eof');
  });

  it('嵌套 cause 为 ECONNRESET 时优先判定连接中断', () => {
    const err = new Error('The operation was aborted', { cause: makeCodedError('ECONNRESET') });
    const result = classifyMcpTransportFailure(err, 'send');
    expect(result.kind).toBe('reset');
    expect(result.retryable).toBe(true);
  });

  it('仅文案含 aborted 且无明确取消信号时不归 aborted', () => {
    const result = classifyMcpTransportFailure(new Error('The operation was aborted'), 'send');
    expect(result.kind).not.toBe('aborted');
  });

  it('ABORT_ERR 错误码归为 aborted 且不可重试', () => {
    const err = makeCodedError('ABORT_ERR', 'operation cancelled');
    const result = classifyMcpTransportFailure(err, 'send');
    expect(result.kind).toBe('aborted');
    expect(result.retryable).toBe(false);
  });

  it('HTTP 404/502/503 可重试，500 不可重试', () => {
    expect(classifyMcpTransportFailure(new Error('HTTP 404: not found'), 'connect').kind).toBe('http-status');
    expect(classifyMcpTransportFailure(new Error('HTTP 404: not found'), 'connect').retryable).toBe(true);
    expect(classifyMcpTransportFailure(new Error('HTTP 502: bad gateway'), 'connect').retryable).toBe(true);
    expect(classifyMcpTransportFailure(new Error('HTTP 503: unavailable'), 'connect').retryable).toBe(true);
    expect(classifyMcpTransportFailure(new Error('HTTP 500: boom'), 'connect').retryable).toBe(false);
  });

  it('Connection failed 兜底不吞带 4xx 状态的鉴权错误', () => {
    const unauthorized = classifyMcpTransportFailure(
      new Error('Connection failed: HTTP 401 Unauthorized'),
      'connect',
    );
    expect(unauthorized.kind).not.toBe('connect');
    expect(unauthorized.kind).toBe('http-status');
    expect(unauthorized.retryable).toBe(false);
    expect(unauthorized.code).toBe(401);

    const forbidden = classifyMcpTransportFailure(
      new Error('Connection failed: HTTP 403 Forbidden'),
      'connect',
    );
    expect(forbidden.kind).not.toBe('connect');
    expect(forbidden.retryable).toBe(false);

    const notFound = classifyMcpTransportFailure(
      new Error('Connection failed: HTTP 404 Not Found'),
      'connect',
    );
    expect(notFound.kind).not.toBe('connect');
  });

  it('Connection failed 文案含 Unauthorized/Forbidden/NotFound 不归 connect', () => {
    for (const text of [
      'Connection failed: Unauthorized',
      'Connection failed: Forbidden',
      'Connection failed: NotFound',
    ]) {
      const result = classifyMcpTransportFailure(new Error(text), 'connect');
      expect(result.kind).not.toBe('connect');
      expect(result.retryable).toBe(false);
    }
  });

  it('Connection failed 纯网络文案仍归 connect 且可重试', () => {
    const result = classifyMcpTransportFailure(new Error('Connection failed'), 'connect');
    expect(result.kind).toBe('connect');
    expect(result.retryable).toBe(true);
  });

  it('未知错误归为 unknown 且不可重试', () => {
    const result = classifyMcpTransportFailure(new Error('tool crashed'), 'send');
    expect(result.kind).toBe('unknown');
    expect(result.retryable).toBe(false);
  });

  it('SSE 无状态码的建连失败归为 connect 且可重试', () => {
    const result = classifyMcpTransportFailure(
      new Error('SSE error: failed to connect'),
      'connect',
    );
    expect(result.kind).toBe('connect');
    expect(result.retryable).toBe(true);
  });

  it('SSE 文案携带 401 时不误判为可重试建连', () => {
    const result = classifyMcpTransportFailure(
      new Error('SSE error: Non-200 status code (401)'),
      'connect',
    );
    expect(result.kind).toBe('http-status');
    expect(result.retryable).toBe(false);
  });

  it('SSE 文案携带 503 时保留可重试分类', () => {
    const result = classifyMcpTransportFailure(
      new Error('SSE error: Non-200 status code (503)'),
      'connect',
    );
    expect(result.kind).toBe('http-status');
    expect(result.retryable).toBe(true);
  });

  it('字符串错误也能分类', () => {
    expect(classifyMcpTransportFailure('getaddrinfo ENOTFOUND host', 'connect').kind).toBe('connect');
  });
});

describe('isRetryableMcpConnectFailure 建连可重试判定', () => {
  it('DNS/socket-open 失败可重试', () => {
    expect(isRetryableMcpConnectFailure(makeCodedError('ENOTFOUND'))).toBe(true);
    expect(isRetryableMcpConnectFailure(makeCodedError('EAI_AGAIN'))).toBe(true);
    expect(isRetryableMcpConnectFailure(new Error('FailedToOpenSocket'))).toBe(true);
  });

  it('连接重置/超时/未知失败不触发建连自动重试', () => {
    expect(isRetryableMcpConnectFailure(makeCodedError('ECONNRESET'))).toBe(false);
    expect(isRetryableMcpConnectFailure(new Error('Request timeout'))).toBe(false);
    expect(isRetryableMcpConnectFailure(new Error('tool crashed'))).toBe(false);
  });
});
