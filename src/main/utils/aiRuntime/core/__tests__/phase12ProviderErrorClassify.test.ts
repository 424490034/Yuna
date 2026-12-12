/**
 * @jest-environment node
 */
// info provider 错误分类补强单测
// info 覆盖：EPROTO / TLS 握手 / 520-524 / MALFORMED_RESPONSE 判瞬时，
// info 以及网关 400 read-body-failed 判上下文溢出

import { decideTransportRetry } from '../llmErrorClassifyCore';
import { isGatewayRequestBodyReadFailure } from '../llmErrorTaxonomyCore';
import { isContextOverflowError } from '../../runtimes/dsh/dshSessionMaintenance';

/** 构造带状态码的错误对象 */
function errWithStatus(status: number, message: string): Error {
  const e = new Error(message);
  (e as Error & { status?: number }).status = status;
  return e;
}

describe('decideTransportRetry · 传输瞬态补强', () => {
  it('EPROTO 判为瞬时传输错误', () => {
    const decision = decideTransportRetry(new Error('write EPROTO -71: ssl handshake'), 0);
    expect(decision).toMatchObject({ retryable: true, reason: 'transport' });
  });

  it('tls handshake 失败判为瞬时传输错误', () => {
    const decision = decideTransportRetry(new Error('tls handshake timeout'), 0);
    expect(decision).toMatchObject({ retryable: true, reason: 'transport' });
  });

  it('520-524 文案判为瞬时', () => {
    for (const code of [520, 521, 522, 523, 524]) {
      const decision = decideTransportRetry(new Error(`upstream returned ${code}`), 0);
      expect(decision).toMatchObject({ retryable: true, reason: 'transport' });
    }
  });

  it('MALFORMED_RESPONSE finish 判为瞬时', () => {
    const decision = decideTransportRetry(new Error('finish reason: MALFORMED_RESPONSE'), 0);
    expect(decision).toMatchObject({ retryable: true, reason: 'transport' });
  });

  it('证书确定性错误不被误判为瞬时', () => {
    expect(decideTransportRetry(new Error('net::ERR_CERT_AUTHORITY_INVALID'), 0)).toMatchObject({
      retryable: false,
      reason: 'UNKNOWN',
    });
  });
});

describe('网关 400 read-body-failed 判上下文溢出', () => {
  const message =
    'The request is invalid: read body failed. Please check the request body, required fields, and request format.';

  it('显式 400 状态命中 read body failed 判溢出', () => {
    expect(isGatewayRequestBodyReadFailure(400, message)).toBe(true);
  });

  it('无结构化状态码但从文案识别显式 400 判溢出', () => {
    expect(isGatewayRequestBodyReadFailure(undefined, `HTTP 400: ${message}`)).toBe(true);
  });

  it('非 400 状态携带同样文案不判溢出', () => {
    for (const status of [408, 429, 500]) {
      expect(isGatewayRequestBodyReadFailure(status, message)).toBe(false);
    }
  });

  it('普通 400 文案不判溢出', () => {
    expect(isGatewayRequestBodyReadFailure(400, 'invalid request payload')).toBe(false);
  });

  it('错误对象经 isContextOverflowError 归类为溢出', () => {
    expect(isContextOverflowError(errWithStatus(400, message))).toBe(true);
  });
});
