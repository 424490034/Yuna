/**
 * @jest-environment node
 */
// info llmErrorClassifyCore 单元测试
// info 覆盖：限流原因细分（中英文）、退避映射、额度快速失败判定、传输层重试统一决策

import {
  calculateRateLimitBackoffMs,
  decideTransportRetry,
  extractErrorStatus,
  extractErrorMessage,
  isOpaqueStatusBody,
  isUsageLimitOutcome,
  parseRateLimitReason,
} from '../llmErrorClassifyCore';

/** 构造带状态码的错误对象 */
function errWithStatus(status: number, message: string): Error {
  const e = new Error(message);
  (e as Error & { status?: number }).status = status;
  return e;
}

describe('parseRateLimitReason 限流原因细分', () => {
  it('英文每分钟限流 → RATE_LIMIT_EXCEEDED', () => {
    expect(parseRateLimitReason('Rate limit exceeded: 429 Too many requests per minute')).toBe(
      'RATE_LIMIT_EXCEEDED',
    );
  });

  it('TPM 节流 → RATE_LIMIT_EXCEEDED（分钟窗口自愈）', () => {
    expect(parseRateLimitReason('inference exceeds tpm limit')).toBe('RATE_LIMIT_EXCEEDED');
  });

  it('并发上限 → CONCURRENT_LIMIT', () => {
    expect(parseRateLimitReason('Too many concurrent requests, please retry')).toBe('CONCURRENT_LIMIT');
  });

  it('模型容量不足 → MODEL_CAPACITY_EXHAUSTED', () => {
    expect(parseRateLimitReason('The model is overloaded, please try again later')).toBe(
      'MODEL_CAPACITY_EXHAUSTED',
    );
  });

  it('账户级额度耗尽 → QUOTA_EXHAUSTED', () => {
    expect(parseRateLimitReason('You have exhausted your quota for this month')).toBe('QUOTA_EXHAUSTED');
  });

  it('余额不足（中文）→ QUOTA_EXHAUSTED', () => {
    expect(parseRateLimitReason('429 已达到 5 小时的使用上限。您的限额将在 2026-08-06 重置。')).toBe(
      'QUOTA_EXHAUSTED',
    );
  });

  it('中文并发上限不误判为额度耗尽', () => {
    expect(parseRateLimitReason('并发请求数已达上限，请稍后重试')).toBe('CONCURRENT_LIMIT');
  });

  it('中文速率上限不误判为额度耗尽', () => {
    expect(parseRateLimitReason('使用速率达到上限')).toBe('RATE_LIMIT_EXCEEDED');
  });

  it('服务端内部错误 → SERVER_ERROR', () => {
    expect(parseRateLimitReason('internal server error')).toBe('SERVER_ERROR');
  });

  it('无信号文案 → UNKNOWN', () => {
    expect(parseRateLimitReason('something went wrong')).toBe('UNKNOWN');
  });
});

describe('calculateRateLimitBackoffMs 退避映射', () => {
  it('并发上限退避为 5s', () => {
    expect(calculateRateLimitBackoffMs('CONCURRENT_LIMIT')).toBe(5000);
  });

  it('限流退避为 30s', () => {
    expect(calculateRateLimitBackoffMs('RATE_LIMIT_EXCEEDED')).toBe(30_000);
  });

  it('额度耗尽退避为 30 分钟', () => {
    expect(calculateRateLimitBackoffMs('QUOTA_EXHAUSTED')).toBe(30 * 60 * 1000);
  });

  it('容量不足退避在 45s±15s 范围内', () => {
    const delay = calculateRateLimitBackoffMs('MODEL_CAPACITY_EXHAUSTED');
    expect(delay).toBeGreaterThanOrEqual(45_000);
    expect(delay).toBeLessThanOrEqual(75_000);
  });
});

describe('isUsageLimitOutcome 额度快速失败判定', () => {
  it('文案命中额度耗尽即判定（无论状态码）', () => {
    expect(isUsageLimitOutcome(undefined, 'insufficient_quota: You exceeded your current quota')).toBe(true);
  });

  it('429 + 并发上限文案不判定为额度（可重试）', () => {
    expect(isUsageLimitOutcome(429, 'Too many concurrent requests')).toBe(false);
  });

  it('429 + 每分钟限流文案不判定为额度（可重试）', () => {
    expect(isUsageLimitOutcome(429, 'Rate limit exceeded per minute')).toBe(false);
  });

  it('402 无信息 body 保守判定为账单上限', () => {
    expect(isUsageLimitOutcome(402, 'HTTP 402 error')).toBe(true);
  });

  it('401 不判定为额度（属认证失败）', () => {
    expect(isUsageLimitOutcome(401, 'Unauthorized')).toBe(false);
  });

  it('无状态无文案不判定', () => {
    expect(isUsageLimitOutcome(undefined, undefined)).toBe(false);
  });
});

describe('isOpaqueStatusBody / 提取工具', () => {
  it('仅状态数字与 HTTP 框架词视为无信息 body', () => {
    expect(isOpaqueStatusBody('HTTP 429 error')).toBe(true);
  });

  it('含可分类文案不算无信息 body', () => {
    expect(isOpaqueStatusBody('429 quota exceeded')).toBe(false);
  });

  it('extractErrorStatus 兼容 status/statusCode 字段', () => {
    expect(extractErrorStatus(errWithStatus(429, 'x'))).toBe(429);
    const e = new Error('x');
    (e as Error & { statusCode?: number }).statusCode = 503;
    expect(extractErrorStatus(e)).toBe(503);
    expect(extractErrorStatus(new Error('x'))).toBeUndefined();
  });

  it('extractErrorMessage 兼容字符串与 Error', () => {
    expect(extractErrorMessage(new Error('boom'))).toBe('boom');
    expect(extractErrorMessage('raw')).toBe('raw');
  });
});

describe('decideTransportRetry 传输层重试统一决策', () => {
  it('用户中止不重试', () => {
    const e = new DOMException('Aborted', 'AbortError');
    expect(decideTransportRetry(e, 0)).toMatchObject({ retryable: false, reason: 'abort' });
  });

  it('认证失败不重试', () => {
    expect(decideTransportRetry(errWithStatus(401, 'Unauthorized'), 0)).toMatchObject({
      retryable: false,
      reason: 'auth',
    });
  });

  it('额度耗尽快速失败不重试', () => {
    expect(decideTransportRetry(errWithStatus(402, 'Insufficient Balance'), 0)).toMatchObject({
      retryable: false,
      reason: 'QUOTA_EXHAUSTED',
    });
  });

  it('连接类错误沿用指数退避且 delayMs ≤ 8250ms', () => {
    const d = decideTransportRetry(new Error('fetch failed'), 2);
    expect(d.retryable).toBe(true);
    expect(d.reason).toBe('transport');
    expect(d.delayMs).toBeLessThanOrEqual(8250);
  });

  it('5xx 沿用指数退避（瞬态抖动不被拉长）', () => {
    const d = decideTransportRetry(errWithStatus(500, 'server exploded'), 0);
    expect(d.retryable).toBe(true);
    expect(d.reason).toBe('transport');
    expect(d.delayMs).toBeLessThanOrEqual(8250);
  });

  it('429 并发上限走 5s 短退避', () => {
    const d = decideTransportRetry(errWithStatus(429, 'Too many concurrent requests'), 0);
    expect(d.retryable).toBe(true);
    expect(d.reason).toBe('CONCURRENT_LIMIT');
    expect(d.delayMs).toBe(5000);
  });

  it('429 通用限流退避受上限收敛（≤15s）', () => {
    const d = decideTransportRetry(errWithStatus(429, 'Too many requests'), 0);
    expect(d.retryable).toBe(true);
    expect(d.delayMs).toBeLessThanOrEqual(15_000);
  });

  it('容量不足文案退避受上限收敛', () => {
    const d = decideTransportRetry(new Error('resource exhausted: model capacity'), 0);
    expect(d.retryable).toBe(true);
    expect(d.delayMs).toBeLessThanOrEqual(15_000);
  });

  it('不可分类错误不重试', () => {
    expect(decideTransportRetry(new Error('weird failure'), 0)).toMatchObject({
      retryable: false,
      reason: 'UNKNOWN',
    });
  });
});
