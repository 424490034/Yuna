/**
 * advisorFailureBackoffCore 单测：连续失败退避倍增、向下抖动、错误文本提示提权、上限与可重试判定
 */

import {
  ADVISOR_FAILURE_BACKOFF_MAX_DELAY_MS,
  isAdvisorRetryableFailure,
  resolveAdvisorFailureBackoff,
  resolveAdvisorFailureText,
} from '../advisorFailureBackoffCore';

describe('resolveAdvisorFailureBackoff 连续失败退避', () => {
  it('连续失败按 2 倍递增（抖动随机为 0 时不衰减）', () => {
    const random = (): number => 0;
    const first = resolveAdvisorFailureBackoff({ attempt: 1, baseDelayMs: 1000, random });
    const second = resolveAdvisorFailureBackoff({ attempt: 2, baseDelayMs: 1000, random });
    const third = resolveAdvisorFailureBackoff({ attempt: 3, baseDelayMs: 1000, random });
    expect([first, second, third]).toEqual([1000, 2000, 4000]);
  });

  it('向下抖动最多 25%', () => {
    expect(resolveAdvisorFailureBackoff({ attempt: 3, baseDelayMs: 1000, random: () => 1 })).toBe(3000);
  });

  it('错误文本中的重试提示优先提权', () => {
    expect(
      resolveAdvisorFailureBackoff({
        attempt: 1,
        baseDelayMs: 50,
        failureText: '429 rate limited retry-after-ms=150',
        random: () => 0,
      }),
    ).toBe(150);
    expect(
      resolveAdvisorFailureBackoff({
        attempt: 1,
        baseDelayMs: 50,
        failureText: 'please retry in 2s',
        random: () => 0,
      }),
    ).toBe(2000);
  });

  it('提示超过上限时按上限截断', () => {
    expect(
      resolveAdvisorFailureBackoff({
        attempt: 1,
        baseDelayMs: 50,
        failureText: 'retry-after-ms=120000',
        random: () => 0,
      }),
    ).toBe(ADVISOR_FAILURE_BACKOFF_MAX_DELAY_MS);
  });

  it('起始等待为 0 时退避为 0，非法序号按首次失败处理', () => {
    expect(resolveAdvisorFailureBackoff({ attempt: 1, baseDelayMs: 0 })).toBe(0);
    expect(resolveAdvisorFailureBackoff({ attempt: 0, baseDelayMs: 1000, random: () => 0 })).toBe(1000);
  });
});

describe('isAdvisorRetryableFailure 可重试判定', () => {
  it('5xx、超时与无状态码的连接类错误可重试', () => {
    expect(isAdvisorRetryableFailure({ statusCode: 503 })).toBe(true);
    expect(isAdvisorRetryableFailure({ statusCode: 408 })).toBe(true);
    expect(isAdvisorRetryableFailure(new Error('socket hang up'))).toBe(true);
  });

  it('鉴权与参数类 4xx 不可重试', () => {
    expect(isAdvisorRetryableFailure({ statusCode: 401 })).toBe(false);
    expect(isAdvisorRetryableFailure({ statusCode: 400 })).toBe(false);
  });

  it('显式 isRetryable 字段优先于状态码', () => {
    expect(isAdvisorRetryableFailure({ isRetryable: false, statusCode: 503 })).toBe(false);
    expect(isAdvisorRetryableFailure({ isRetryable: true, statusCode: 401 })).toBe(true);
  });
});

describe('resolveAdvisorFailureText 失败文本', () => {
  it('拼接错误消息与 cause 消息', () => {
    const error = new Error('outer', { cause: new Error('inner retry-after-ms=30') });
    expect(resolveAdvisorFailureText(error)).toContain('outer');
    expect(resolveAdvisorFailureText(error)).toContain('retry-after-ms=30');
  });

  it('非 Error 对象回退原始字符串', () => {
    expect(resolveAdvisorFailureText('boom')).toBe('boom');
  });
});
