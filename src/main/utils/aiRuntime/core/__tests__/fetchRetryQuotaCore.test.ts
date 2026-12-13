/**
 * @jest-environment node
 */
// info fetchRetryQuotaCore 单元测试：body 配额 8 类正则抽取、最长匹配、0 保留、无信号兜底
// info 附带零额度响应头识别（x-ratelimit-limit*）
import { extractQuotaResetMs, getZeroRateLimitHeader } from '../fetchRetryQuotaCore';

describe('extractQuotaResetMs', () => {
  it('reset after 18h31m10s（复合余数）', () => {
    expect(extractQuotaResetMs('Your quota will reset after 18h31m10s')).toBe(
      ((18 * 60 + 31) * 60 + 10) * 1000,
    );
  });

  it('Please retry in 250ms', () => {
    expect(extractQuotaResetMs('Please retry in 250ms')).toBe(250);
  });

  it('"retryDelay": "34s" JSON 字段', () => {
    expect(extractQuotaResetMs('{"error":{"details":[{"retryDelay":"34s"}]}}')).toBe(34_000);
  });

  it('try again in 5 min', () => {
    expect(extractQuotaResetMs('The model is busy, try again in 5 min')).toBe(300_000);
  });

  it('try again in ~158 min', () => {
    expect(extractQuotaResetMs('try again in ~158 min.')).toBe(158 * 60_000);
  });

  it('Resets in 3 days', () => {
    expect(extractQuotaResetMs('Resets in 3 days')).toBe(3 * 86_400_000);
  });

  it('Resets in 2hr 15min（复合余数补全）', () => {
    expect(extractQuotaResetMs('Resets in 2hr 15min')).toBe(2 * 3_600_000 + 15 * 60_000);
  });

  it('reset in 9 hours 45 minutes（拼写单位也计分钟）', () => {
    expect(extractQuotaResetMs('Your limit will reset in 9 hours 45 minutes')).toBe(
      9 * 3_600_000 + 45 * 60_000,
    );
  });

  it('resets in 1 hour 1 minute（单数单位也计分钟）', () => {
    expect(extractQuotaResetMs('resets in 1 hour 1 minute')).toBe(3_600_000 + 60_000);
  });

  it('retry-after-ms=98497000', () => {
    expect(extractQuotaResetMs('retry-after-ms=98497000')).toBe(98_497_000);
  });

  it('多条信号并存取最长匹配', () => {
    expect(extractQuotaResetMs('Please retry in 1s, or try again in 2 min')).toBe(120_000);
  });

  it('显式 retry-after-ms=0 保留为 0（立即重试）', () => {
    expect(extractQuotaResetMs('retry-after-ms=0')).toBe(0);
  });

  it('绝对重置戳参与竞争（时区无关）', () => {
    const body = 'Your limit will reset at 2030-01-01 00:00:00';
    const expected = Date.parse('2030-01-01T00:00:00+08:00') - Date.now();
    const ms = extractQuotaResetMs(body, { naiveResetTimezoneOffset: '+08:00' });
    expect(ms).toBeDefined();
    expect(Math.abs((ms as number) - expected)).toBeLessThan(2000);
  });

  it('无任何信号返回 undefined（由调用方走 naive 兜底）', () => {
    expect(extractQuotaResetMs('something went wrong')).toBeUndefined();
    expect(extractQuotaResetMs(undefined)).toBeUndefined();
  });
});

describe('getZeroRateLimitHeader 零额度响应头', () => {
  it('识别 Headers 中限值为 0 的 x-ratelimit-limit* 头', () => {
    const headers = new Headers({
      'x-ratelimit-limit-req-minute': '0',
      'x-ratelimit-remaining-req-minute': '0',
    });
    expect(getZeroRateLimitHeader(headers)).toBe('x-ratelimit-limit-req-minute');
  });

  it('识别普通对象并忽略大小写与首尾空白', () => {
    expect(
      getZeroRateLimitHeader({ 'X-RateLimit-Limit-Requests': ' 0 ' }),
    ).toBe('x-ratelimit-limit-requests');
  });

  it('兼容标准 x-ratelimit-limit 头', () => {
    expect(getZeroRateLimitHeader({ 'x-ratelimit-limit': '0' })).toBe('x-ratelimit-limit');
  });

  it('非零限值或缺失头返回 undefined', () => {
    expect(getZeroRateLimitHeader({ 'x-ratelimit-limit-req-minute': '60' })).toBeUndefined();
    expect(getZeroRateLimitHeader({ 'x-ratelimit-remaining-req-minute': '0' })).toBeUndefined();
    expect(getZeroRateLimitHeader(undefined)).toBeUndefined();
  });
});
