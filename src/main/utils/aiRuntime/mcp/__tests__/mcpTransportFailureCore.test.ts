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

  it('HTTP 404/502/503 可重试，500 不可重试', () => {
    expect(classifyMcpTransportFailure(new Error('HTTP 404: not found'), 'connect').kind).toBe('http-status');
    expect(classifyMcpTransportFailure(new Error('HTTP 404: not found'), 'connect').retryable).toBe(true);
    expect(classifyMcpTransportFailure(new Error('HTTP 502: bad gateway'), 'connect').retryable).toBe(true);
    expect(classifyMcpTransportFailure(new Error('HTTP 503: unavailable'), 'connect').retryable).toBe(true);
    expect(classifyMcpTransportFailure(new Error('HTTP 500: boom'), 'connect').retryable).toBe(false);
  });

  it('未知错误归为 unknown 且不可重试', () => {
    const result = classifyMcpTransportFailure(new Error('tool crashed'), 'send');
    expect(result.kind).toBe('unknown');
    expect(result.retryable).toBe(false);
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
