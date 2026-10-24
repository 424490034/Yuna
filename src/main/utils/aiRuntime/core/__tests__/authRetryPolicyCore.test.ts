/**
 * 鉴权失败重试策略核心单测。
 */

import {
  AUTH_RETRY_MAX_ATTEMPTS,
  classifyAuthFailure,
  extractAuthStatusFromError,
  planAuthRetry,
} from '../authRetryPolicyCore';

describe('classifyAuthFailure', () => {
  it('识别 401/403/429，其余为 none', () => {
    expect(classifyAuthFailure(401)).toBe('unauthorized');
    expect(classifyAuthFailure(403)).toBe('forbidden');
    expect(classifyAuthFailure(429)).toBe('rate-limited');
    expect(classifyAuthFailure(500)).toBe('none');
    expect(classifyAuthFailure(undefined)).toBe('none');
  });
});

describe('planAuthRetry', () => {
  it('401 先原地刷新重试', () => {
    expect(planAuthRetry({ status: 401, attempt: 0, hasSibling: false }).action).toBe('retry-same');
  });

  it('403/429 有兄弟凭据时直接轮转，无兄弟凭据停止', () => {
    expect(planAuthRetry({ status: 403, attempt: 0, hasSibling: true }).action).toBe('rotate');
    expect(planAuthRetry({ status: 429, attempt: 0, hasSibling: true }).action).toBe('rotate');
    expect(planAuthRetry({ status: 403, attempt: 0, hasSibling: false }).action).toBe('stop');
  });

  it('达到尝试上限与非鉴权错误停止', () => {
    expect(
      planAuthRetry({ status: 401, attempt: AUTH_RETRY_MAX_ATTEMPTS, hasSibling: true }).action,
    ).toBe('stop');
    expect(planAuthRetry({ status: 500, attempt: 0, hasSibling: true }).action).toBe('stop');
  });
});

describe('extractAuthStatusFromError', () => {
  it('从消息文本提取状态码与关键词', () => {
    expect(extractAuthStatusFromError(new Error('HTTP 429 Too Many Requests'))).toBe(429);
    expect(extractAuthStatusFromError(new Error('UnauthorizedError: token expired'))).toBe(401);
    expect(extractAuthStatusFromError('Forbidden')).toBe(403);
    expect(extractAuthStatusFromError(new Error('network down'))).toBeUndefined();
  });
});
