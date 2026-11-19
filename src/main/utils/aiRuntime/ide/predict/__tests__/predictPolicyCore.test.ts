/**
 * Predict 策略核心测试：默认关闭、显式启用、引擎校验、预算边界与失败回退原因。
 */

import {
  DEFAULT_MAX_CONTEXT_CHARS,
  DEFAULT_MAX_TOKENS,
  DEFAULT_TIMEOUT_MS,
  HARD_MAX_CONTEXT_CHARS,
  HARD_MAX_TOKENS,
  HARD_TIMEOUT_MS,
  MIN_MAX_CONTEXT_CHARS,
  MIN_MAX_TOKENS,
  MIN_TIMEOUT_MS,
  evaluatePredictRequest,
  resolvePredictFallback,
  resolvePredictPolicy,
} from '../predictPolicyCore';

describe('predictPolicyCore 默认关闭与启用', () => {
  it('缺省策略关闭、本地优先且使用默认边界', () => {
    const policy = resolvePredictPolicy();

    expect(policy.enabled).toBe(false);
    expect(policy.localOnly).toBe(true);
    expect(policy.method).toBe('ngram');
    expect(policy.timeoutMs).toBe(DEFAULT_TIMEOUT_MS);
    expect(policy.maxTokens).toBe(DEFAULT_MAX_TOKENS);
    expect(policy.maxContextChars).toBe(DEFAULT_MAX_CONTEXT_CHARS);
  });

  it('仅显式 true 才启用', () => {
    expect(resolvePredictPolicy({ enabled: false }).enabled).toBe(false);
    expect(resolvePredictPolicy({ enabled: true }).enabled).toBe(true);
  });

  it('关闭时请求被拒绝且不提供回退', () => {
    const policy = resolvePredictPolicy();
    const result = evaluatePredictRequest(policy, { contextChars: 10 });

    expect(result.allowed).toBe(false);
    expect(result.reason).toBe('disabled');
    expect(result.fallback).toBeNull();
  });
});

describe('predictPolicyCore 引擎与方法校验', () => {
  it('自动解析为 ngram，未知引擎回退 ngram', () => {
    expect(resolvePredictPolicy({ enabled: true, method: 'auto' }).method).toBe('ngram');
    expect(resolvePredictPolicy({ enabled: true, method: 'ngram' }).method).toBe('ngram');
    expect(resolvePredictPolicy({ enabled: true, method: 'smollm' }).method).toBe('smollm');
    expect(resolvePredictPolicy({ enabled: true, method: 'unknown' }).method).toBe('ngram');
  });

  it('apple 仅在 macOS 保持，其它平台回退 ngram', () => {
    expect(resolvePredictPolicy({ enabled: true, method: 'apple' }, { platform: 'darwin' }).method).toBe('apple');
    expect(resolvePredictPolicy({ enabled: true, method: 'apple' }, { platform: 'linux' }).method).toBe('ngram');
  });

  it('请求中的非法引擎返回 invalid-method 并回退 ngram', () => {
    const policy = resolvePredictPolicy({ enabled: true });
    const result = evaluatePredictRequest(policy, { method: 'bogus', contextChars: 10 });

    expect(result.allowed).toBe(false);
    expect(result.reason).toBe('invalid-method');
    expect(result.fallback).toBe('ngram');
  });
});

describe('predictPolicyCore 边界与失败回退', () => {
  it('超时、令牌与上下文边界被收敛', () => {
    const small = resolvePredictPolicy({ enabled: true, timeoutMs: 1, maxTokens: 0, maxContextChars: 1 });
    const large = resolvePredictPolicy({
      enabled: true,
      timeoutMs: 10_000_000,
      maxTokens: 10_000_000,
      maxContextChars: 10_000_000,
    });

    expect(small.timeoutMs).toBe(MIN_TIMEOUT_MS);
    expect(small.maxTokens).toBe(MIN_MAX_TOKENS);
    expect(small.maxContextChars).toBe(MIN_MAX_CONTEXT_CHARS);
    expect(large.timeoutMs).toBe(HARD_TIMEOUT_MS);
    expect(large.maxTokens).toBe(HARD_MAX_TOKENS);
    expect(large.maxContextChars).toBe(HARD_MAX_CONTEXT_CHARS);
  });

  it('超长上下文返回 context-exceeded 并回退 ngram', () => {
    const policy = resolvePredictPolicy({ enabled: true, maxContextChars: 100 });
    const result = evaluatePredictRequest(policy, { contextChars: 101 });

    expect(result.allowed).toBe(false);
    expect(result.reason).toBe('context-exceeded');
    expect(result.fallback).toBe('ngram');
  });

  it('请求令牌数被策略上限约束', () => {
    const policy = resolvePredictPolicy({ enabled: true, maxTokens: 64 });
    const result = evaluatePredictRequest(policy, { contextChars: 10, maxTokens: 500 });

    expect(result.allowed).toBe(true);
    expect(result.maxTokens).toBe(64);
  });

  it('超时与引擎不可用均回退 ngram，关闭时无回退', () => {
    const policy = resolvePredictPolicy({ enabled: true });

    expect(resolvePredictFallback(policy, 'timeout')).toEqual({ fallback: 'ngram', reason: 'timeout' });
    expect(resolvePredictFallback(policy, 'engine-unavailable')).toEqual({
      fallback: 'ngram',
      reason: 'engine-unavailable',
    });
    expect(resolvePredictFallback(resolvePredictPolicy(), 'engine-error')).toEqual({
      fallback: null,
      reason: 'disabled',
    });
  });
});
