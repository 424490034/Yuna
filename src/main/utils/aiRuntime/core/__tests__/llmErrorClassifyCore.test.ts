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
  isSignedContentRejection,
  isUsageLimitOutcome,
  parseRateLimitReason,
} from '../llmErrorClassifyCore';
import { buildNetworkFailureMessage, classifyNetworkFailure } from '../networkErrorCopy';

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

  it('账单类额度文案 + x-should-retry true 仍不重试（计费墙不可被头覆盖）', () => {
    for (const message of [
      'prepaid balance is used up',
      'monthly spend limit reached',
      'usage credits are required',
    ]) {
      const error = errWithStatus(429, message);
      (error as Error & { headers?: Headers }).headers = new Headers({ 'x-should-retry': 'true' });
      expect(decideTransportRetry(error, 0)).toMatchObject({
        retryable: false,
        reason: 'QUOTA_EXHAUSTED',
      });
    }
  });

  it('认证错误 + x-should-retry true 仍不重试（头不得覆盖 auth）', () => {
    const error = errWithStatus(401, 'Unauthorized');
    (error as Error & { headers?: Headers }).headers = new Headers({ 'x-should-retry': 'true' });
    expect(decideTransportRetry(error, 0)).toMatchObject({
      retryable: false,
      reason: 'auth',
    });
  });

  it('Chromium 网络栈瞬态码 → 传输类退避（与 isRetryableTransportError 同口径）', () => {
    const d = decideTransportRetry(new Error('net::ERR_FAILED'), 1);
    expect(d.retryable).toBe(true);
    expect(d.reason).toBe('transport');
    expect(decideTransportRetry(new Error('net::ERR_HTTP2_PROTOCOL_ERROR'), 0).retryable).toBe(true);
    // info 确定性码不经家族兜底误判为传输瞬态
    expect(decideTransportRetry(new Error('net::ERR_CERT_AUTHORITY_INVALID'), 0)).toMatchObject({
      retryable: false,
      reason: 'UNKNOWN',
    });
  });
});

// info 构造带底层错误码的错误对象（模拟 Node 网络栈 errno 形态）
function errWithCode(code: string, message: string): TypeError {
  const e = new TypeError(message);
  (e as Error & { code?: string }).code = code;
  return e;
}

describe('classifyNetworkFailure 网络失败类别判定', () => {
  it('undici fetch failed + cause ENOTFOUND → dns（沿 cause 链走查）', () => {
    const cause = errWithCode('ENOTFOUND', 'getaddrinfo ENOTFOUND api.example.com');
    const wrapped = new TypeError('fetch failed');
    (wrapped as { cause?: unknown }).cause = cause;
    expect(classifyNetworkFailure(wrapped)).toEqual({ kind: 'dns', code: 'ENOTFOUND' });
  });

  it('EAI_AGAIN 文案命中 → dns（DNS 暂时性失败归域名解析）', () => {
    expect(classifyNetworkFailure(new Error('getaddrinfo EAI_AGAIN api.example.com'))).toEqual({
      kind: 'dns',
    });
  });

  it('ECONNREFUSED 错误码 → refused', () => {
    expect(classifyNetworkFailure(errWithCode('ECONNREFUSED', 'connect ECONNREFUSED 127.0.0.1:443'))).toEqual({
      kind: 'refused',
      code: 'ECONNREFUSED',
    });
  });

  it('ENETUNREACH 文案命中 → offline（网络不可达）', () => {
    expect(classifyNetworkFailure(new Error('connect ENETUNREACH 1.2.3.4:443'))).toEqual({
      kind: 'offline',
    });
  });

  it('AggregateError branches 含 ECONNREFUSED → refused（聚合分支走查）', () => {
    const branch = errWithCode('ECONNREFUSED', 'connect ECONNREFUSED 127.0.0.1:8080');
    const aggregate = new AggregateError([branch], 'fetch failed');
    expect(classifyNetworkFailure(aggregate)).toEqual({ kind: 'refused', code: 'ECONNREFUSED' });
  });

  it('ETIMEDOUT 错误码 → timeout', () => {
    expect(classifyNetworkFailure(errWithCode('ETIMEDOUT', 'connect ETIMEDOUT 1.2.3.4:443'))).toEqual({
      kind: 'timeout',
      code: 'ETIMEDOUT',
    });
  });

  it('响应头超时文案 → timeout（无结构化错误码时不带 code）', () => {
    expect(classifyNetworkFailure(new Error('LLM response headers timeout after 600000ms'))).toEqual({
      kind: 'timeout',
    });
  });

  it('裸 fetch failed 无 cause → 不可判定（回落通用文案）', () => {
    expect(classifyNetworkFailure(new TypeError('fetch failed'))).toBeUndefined();
  });

  it('ECONNRESET 不属四类 → 不可判定（保持回落语义）', () => {
    expect(classifyNetworkFailure(errWithCode('ECONNRESET', 'socket hang up'))).toBeUndefined();
  });

  it('cause 循环引用不死循环（返回 undefined）', () => {
    const a: Error & { cause?: unknown } = new Error('a');
    const b: Error & { cause?: unknown } = new Error('b');
    a.cause = b;
    b.cause = a;
    expect(classifyNetworkFailure(a)).toBeUndefined();
  });

  it('非 Error 字符串文案仍可判定', () => {
    expect(classifyNetworkFailure('getaddrinfo ENOTFOUND api.example.com')).toEqual({ kind: 'dns' });
  });
});

describe('buildNetworkFailureMessage 网络失败用户文案（单一出口）', () => {
  it('dns 类 → 域名解析文案并附底层错误码', () => {
    const cause = errWithCode('ENOTFOUND', 'getaddrinfo ENOTFOUND api.example.com');
    const wrapped = new TypeError('fetch failed');
    (wrapped as { cause?: unknown }).cause = cause;
    const msg = buildNetworkFailureMessage(wrapped);
    expect(msg).toContain('域名解析失败');
    expect(msg).toContain('ENOTFOUND');
  });

  it('refused 类 → 连接拒绝文案', () => {
    expect(buildNetworkFailureMessage(errWithCode('ECONNREFUSED', 'connect ECONNREFUSED 127.0.0.1:443'))).toContain(
      '拒绝连接',
    );
  });

  it('offline 类 → 网络不可达文案', () => {
    expect(buildNetworkFailureMessage(new Error('connect ENETUNREACH 1.2.3.4:443'))).toContain('网络不可达');
  });

  it('timeout 类 → 调用超时文案（与既有通用超时文案一致）', () => {
    expect(buildNetworkFailureMessage(new Error('Request timed out'))).toBe('AI 调用超时，请检查网络后重试');
  });

  it('不可判定 → undefined（由调用方回落通用文案）', () => {
    expect(buildNetworkFailureMessage(new TypeError('fetch failed'))).toBeUndefined();
  });
});

describe('isSignedContentRejection 签名内容拒绝', () => {
  it('Anthropic 400 + compaction_content_mismatch 判为签名拒绝', () => {
    expect(
      isSignedContentRejection('anthropic-messages', {
        status: 400,
        message: '400 invalid_request_error: compaction_content_mismatch: unexpected EOF',
      }),
    ).toBe(true);
  });

  it('夹带 quota exceeded 仍优先判为签名拒绝', () => {
    expect(
      isSignedContentRejection('anthropic-messages', {
        status: 400,
        message: '400 compaction_content_mismatch; quota exceeded',
      }),
    ).toBe(true);
  });

  it('紧邻 prompt is too long 仍判为签名拒绝', () => {
    expect(
      isSignedContentRejection('anthropic-messages', {
        status: 400,
        message: '400 compaction_content_mismatch: prompt is too long',
      }),
    ).toBe(true);
  });

  it('不可变 latest thinking 被修改判为签名拒绝', () => {
    expect(
      isSignedContentRejection('anthropic-messages', {
        status: 400,
        message: '400 immutable latest thinking cannot be modified',
      }),
    ).toBe(true);
  });

  it('非 Anthropic 协议不判为签名拒绝', () => {
    expect(
      isSignedContentRejection('openai-responses', {
        status: 400,
        message: '400 compaction_content_mismatch',
      }),
    ).toBe(false);
    expect(isSignedContentRejection(undefined, { message: '400 compaction_content_mismatch' })).toBe(
      false,
    );
  });

  it('429 / 非 400 状态不算签名拒绝', () => {
    expect(
      isSignedContentRejection('anthropic-messages', {
        status: 429,
        message: '429 compaction_content_mismatch',
      }),
    ).toBe(false);
    expect(
      isSignedContentRejection('anthropic-messages', {
        message: '429 compaction_content_mismatch',
      }),
    ).toBe(false);
  });

  it('普通 400 参数错误不算签名拒绝', () => {
    expect(
      isSignedContentRejection('anthropic-messages', {
        status: 400,
        message: '400 invalid_request_error: bad parameter',
      }),
    ).toBe(false);
  });

  it('decideTransportRetry 命中签名拒绝时短路为不可重试', () => {
    const error = errWithStatus(400, '400 invalid_request_error: compaction_content_mismatch');
    (error as Error & { headers?: Headers }).headers = new Headers({ 'x-should-retry': 'true' });
    expect(decideTransportRetry(error, 0, 'anthropic-messages')).toMatchObject({
      retryable: false,
      reason: 'signed-content',
    });
  });

  it('普通 400 与 429 的重试决策不受签名判定影响', () => {
    expect(
      decideTransportRetry(errWithStatus(400, 'invalid request payload'), 0, 'anthropic-messages'),
    ).toMatchObject({ retryable: false, reason: 'UNKNOWN' });
    expect(
      decideTransportRetry(errWithStatus(429, 'Too many requests'), 0, 'anthropic-messages'),
    ).toMatchObject({ retryable: true });
  });
});
