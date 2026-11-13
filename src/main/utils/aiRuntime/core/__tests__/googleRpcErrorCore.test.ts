/**
 * @jest-environment node
 */
// info Google RPC 结构化限流细分测试（QuotaFailure / RetryInfo / ErrorInfo）
import { decideTransportRetry, isUsageLimitOutcome, parseRateLimitReason } from '../llmErrorClassifyCore';

/** 构造 RESOURCE_EXHAUSTED 错误体 */
function rpcBody(details: unknown[], message = 'Resource exhausted'): string {
  return JSON.stringify({ error: { code: 429, status: 'RESOURCE_EXHAUSTED', message, details } });
}

describe('Google RPC details 结构化细分', () => {
  it('QuotaFailure 日配额耗尽 → QUOTA_EXHAUSTED', () => {
    const body = rpcBody([
      {
        '@type': 'type.googleapis.com/google.rpc.QuotaFailure',
        violations: [{ quotaId: 'GenerateRequestsPerDayPerProject', quotaValue: '0' }],
      },
    ]);
    expect(parseRateLimitReason(body)).toBe('QUOTA_EXHAUSTED');
    expect(isUsageLimitOutcome(429, body)).toBe(true);
  });

  it('QuotaFailure 每分钟窗口 + 短 RetryInfo → RATE_LIMIT_EXCEEDED', () => {
    const body = rpcBody([
      {
        '@type': 'type.googleapis.com/google.rpc.QuotaFailure',
        violations: [{ quotaId: 'GenerateRequestsPerMinute', quotaValue: '60' }],
      },
      {
        '@type': 'type.googleapis.com/google.rpc.RetryInfo',
        retryDelay: '10s',
      },
    ]);
    expect(parseRateLimitReason(body)).toBe('RATE_LIMIT_EXCEEDED');
    expect(isUsageLimitOutcome(429, body)).toBe(false);
  });

  it('短窗口 + 长 RetryInfo → QUOTA_EXHAUSTED（窗口实为长周期）', () => {
    const body = rpcBody([
      {
        '@type': 'type.googleapis.com/google.rpc.QuotaFailure',
        violations: [{ quotaId: 'GenerateRequestsPerMinute' }],
      },
      {
        '@type': 'type.googleapis.com/google.rpc.RetryInfo',
        retryDelay: '600s',
      },
    ]);
    expect(parseRateLimitReason(body)).toBe('QUOTA_EXHAUSTED');
  });

  it('ErrorInfo QUOTA_EXHAUSTED 优先于泛化限流', () => {
    const body = rpcBody([
      { '@type': 'type.googleapis.com/google.rpc.ErrorInfo', reason: 'RATE_LIMIT_EXCEEDED' },
      { '@type': 'type.googleapis.com/google.rpc.ErrorInfo', reason: 'QUOTA_EXHAUSTED' },
    ]);
    expect(parseRateLimitReason(body)).toBe('QUOTA_EXHAUSTED');
  });

  it('ErrorInfo MODEL_CAPACITY_EXHAUSTED → 容量不足（可短退避）', () => {
    const body = rpcBody([
      { '@type': 'type.googleapis.com/google.rpc.ErrorInfo', reason: 'MODEL_CAPACITY_EXHAUSTED' },
    ]);
    expect(parseRateLimitReason(body)).toBe('MODEL_CAPACITY_EXHAUSTED');
    expect(isUsageLimitOutcome(429, body)).toBe(false);
  });
});

describe('x-should-retry 头覆盖重试裁决', () => {
  /** 构造带响应头的错误 */
  function errWithHeaders(status: number, message: string, headers: Record<string, string>): Error {
    const error = new Error(message);
    Object.assign(error, { status, headers: new Headers(headers) });
    return error;
  }

  it('false 压过 5xx 瞬态判定', () => {
    expect(decideTransportRetry(errWithHeaders(503, 'upstream down', { 'x-should-retry': 'false' }), 0)).toMatchObject({
      retryable: false,
    });
  });

  it('true 压过 4xx 终态判定', () => {
    expect(decideTransportRetry(errWithHeaders(400, 'bad payload', { 'x-should-retry': 'true' }), 0)).toMatchObject({
      retryable: true,
    });
  });

  it('额度上限仍优先判不可重试（头不得让计费墙重放）', () => {
    expect(
      decideTransportRetry(errWithHeaders(402, 'Insufficient Balance', { 'x-should-retry': 'true' }), 0),
    ).toMatchObject({ retryable: false, reason: 'QUOTA_EXHAUSTED' });
  });
});
