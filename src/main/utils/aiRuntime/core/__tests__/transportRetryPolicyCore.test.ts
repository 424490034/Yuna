/**
 * @jest-environment node
 */
// info 步级传输重试策略测试：次数、500ms 起倍增封顶 10s、±10% 抖动、Retry-After 上限采纳与超限拒绝
import {
  computeTransportRetryBackoffMs,
  decideTransportRetryDelayMs,
  TRANSPORT_RETRY_INITIAL_DELAY_MS,
  TRANSPORT_RETRY_JITTER_RATIO,
  TRANSPORT_RETRY_MAX_DELAY_MS,
  TRANSPORT_RETRY_MAX_RETRIES,
} from '../transportRetryPolicyCore';

describe('transportRetryPolicyCore 步级退避策略', () => {
  it('缺省最多重试 5 次、首次 500ms、封顶 10s、抖动 ±10%', () => {
    expect(TRANSPORT_RETRY_MAX_RETRIES).toBe(5);
    expect(TRANSPORT_RETRY_INITIAL_DELAY_MS).toBe(500);
    expect(TRANSPORT_RETRY_MAX_DELAY_MS).toBe(10_000);
    expect(TRANSPORT_RETRY_JITTER_RATIO).toBe(0.1);
  });

  it('指数退避按 2 倍增长并封顶 10s，抖动落在 ±10% 区间', () => {
    expect(computeTransportRetryBackoffMs(1, () => 0.5)).toBe(500);
    expect(computeTransportRetryBackoffMs(2, () => 0.5)).toBe(1000);
    expect(computeTransportRetryBackoffMs(3, () => 0.5)).toBe(2000);
    expect(computeTransportRetryBackoffMs(4, () => 0.5)).toBe(4000);
    expect(computeTransportRetryBackoffMs(5, () => 0.5)).toBe(8000);
    expect(computeTransportRetryBackoffMs(6, () => 0.5)).toBe(10_000);
    expect(computeTransportRetryBackoffMs(1, () => 0)).toBe(450);
    expect(computeTransportRetryBackoffMs(1, () => 1)).toBe(550);
    expect(computeTransportRetryBackoffMs(10, () => 1)).toBe(10_000);
  });

  it('Retry-After 在上限内优先采用，超出上限拒绝本次重试', () => {
    expect(decideTransportRetryDelayMs(1, 3000, () => 0.5)).toEqual({
      retryable: true,
      delayMs: 3000,
    });
    expect(decideTransportRetryDelayMs(1, 10_000, () => 0.5)).toEqual({
      retryable: true,
      delayMs: 10_000,
    });
    expect(decideTransportRetryDelayMs(1, 30_000, () => 0.5)).toEqual({
      retryable: false,
      delayMs: 0,
    });
    expect(decideTransportRetryDelayMs(2, undefined, () => 0.5)).toEqual({
      retryable: true,
      delayMs: 1000,
    });
    expect(decideTransportRetryDelayMs(2, Number.NaN, () => 0.5)).toEqual({
      retryable: true,
      delayMs: 1000,
    });
  });
});
