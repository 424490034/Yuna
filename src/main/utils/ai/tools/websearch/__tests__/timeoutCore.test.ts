/**
 * timeoutCore 单测：检索超时配置归一化与边界夹取
 * @jest-environment node
 */

import {
  DEFAULT_SEARCH_TIMEOUT_SECONDS,
  MAX_SEARCH_TIMEOUT_SECONDS,
  MIN_SEARCH_TIMEOUT_SECONDS,
  normalizeSearchTimeoutSeconds,
  resolveSearchTimeoutMs,
} from '../timeoutCore';

describe('normalizeSearchTimeoutSeconds', () => {
  it('非法/缺失回退缺省 60 秒', () => {
    expect(normalizeSearchTimeoutSeconds(undefined)).toBe(DEFAULT_SEARCH_TIMEOUT_SECONDS);
    expect(normalizeSearchTimeoutSeconds(null)).toBe(DEFAULT_SEARCH_TIMEOUT_SECONDS);
    expect(normalizeSearchTimeoutSeconds(0)).toBe(DEFAULT_SEARCH_TIMEOUT_SECONDS);
    expect(normalizeSearchTimeoutSeconds(-3)).toBe(DEFAULT_SEARCH_TIMEOUT_SECONDS);
    expect(normalizeSearchTimeoutSeconds('abc')).toBe(DEFAULT_SEARCH_TIMEOUT_SECONDS);
  });

  it('合法值保留并向上取整', () => {
    expect(normalizeSearchTimeoutSeconds(12)).toBe(12);
    expect(normalizeSearchTimeoutSeconds(12.2)).toBe(13);
    expect(normalizeSearchTimeoutSeconds('30')).toBe(30);
  });

  it('夹取到 1~300 秒', () => {
    expect(normalizeSearchTimeoutSeconds(0.4)).toBe(MIN_SEARCH_TIMEOUT_SECONDS);
    expect(normalizeSearchTimeoutSeconds(999)).toBe(MAX_SEARCH_TIMEOUT_SECONDS);
  });
});

describe('resolveSearchTimeoutMs', () => {
  it('秒转毫秒', () => {
    expect(resolveSearchTimeoutMs(60)).toBe(60_000);
    expect(resolveSearchTimeoutMs(undefined)).toBe(DEFAULT_SEARCH_TIMEOUT_SECONDS * 1_000);
  });
});
