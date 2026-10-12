/**
 * @jest-environment node
 */
// info retryAfterCore 单元测试：头部三级来源取最大 + 时区无关重置戳 + 错误头提取
import {
  extractResetStampMs,
  getHeadersFromError,
  getRetryAfterMsFromHeaders,
  resolveNaiveResetTimezoneOffset,
} from '../retryAfterCore';

describe('getRetryAfterMsFromHeaders', () => {
  it('retry-after-ms 毫秒增量直接透传', () => {
    expect(getRetryAfterMsFromHeaders(new Headers({ 'retry-after-ms': '5000' }))).toBe(5000);
  });

  it('retry-after 数值秒换算为毫秒', () => {
    expect(getRetryAfterMsFromHeaders(new Headers({ 'retry-after': '3' }))).toBe(3000);
  });

  it('三级来源取最大值', () => {
    const headers = new Headers({ 'retry-after-ms': '5000', 'x-ratelimit-reset-after': '10' });
    expect(getRetryAfterMsFromHeaders(headers)).toBe(10_000);
  });

  it('x-ratelimit-reset-ms 小值为增量', () => {
    expect(getRetryAfterMsFromHeaders(new Headers({ 'x-ratelimit-reset-ms': '4000' }))).toBe(4000);
  });

  it('x-ratelimit-reset-ms 大值为纪元毫秒（换算为到点之差）', () => {
    const target = Date.now() + 60_000;
    const delay = getRetryAfterMsFromHeaders(new Headers({ 'x-ratelimit-reset-ms': String(target) }));
    expect(delay).toBeGreaterThan(55_000);
    expect(delay).toBeLessThanOrEqual(60_000);
  });

  it('x-ratelimit-reset 纪元秒换算为到点之差', () => {
    const target = Math.floor(Date.now() / 1000) + 60;
    const delay = getRetryAfterMsFromHeaders(new Headers({ 'x-ratelimit-reset': String(target) }));
    expect(delay).toBeGreaterThan(55_000);
    expect(delay).toBeLessThanOrEqual(61_000);
  });

  it('retry-after 支持 HTTP 日期形式', () => {
    const date = new Date(Date.now() + 30_000).toUTCString();
    const delay = getRetryAfterMsFromHeaders(new Headers({ 'retry-after': date }));
    expect(delay).toBeGreaterThan(20_000);
    expect(delay).toBeLessThanOrEqual(30_000);
  });

  it('普通对象头大小写不敏感', () => {
    expect(getRetryAfterMsFromHeaders({ 'Retry-After-Ms': '1500' })).toBe(1500);
  });

  it('无信号返回 undefined', () => {
    expect(getRetryAfterMsFromHeaders(new Headers())).toBeUndefined();
    expect(getRetryAfterMsFromHeaders(undefined)).toBeUndefined();
  });
});

describe('resolveNaiveResetTimezoneOffset', () => {
  it('Z.AI/Zhipu 系返回北京 UTC+8', () => {
    expect(resolveNaiveResetTimezoneOffset('zhipu')).toBe('+08:00');
    expect(resolveNaiveResetTimezoneOffset('Z-AI')).toBe('+08:00');
  });

  it('未声明时区的 provider 返回 undefined', () => {
    expect(resolveNaiveResetTimezoneOffset('openai')).toBeUndefined();
    expect(resolveNaiveResetTimezoneOffset(undefined)).toBeUndefined();
  });
});

describe('extractResetStampMs', () => {
  it('带配置偏移的英文重置戳按该时区解析', () => {
    const body = 'Your limit will reset at 2030-01-01 00:00:00';
    const expected = Date.parse('2030-01-01T00:00:00+08:00') - Date.now();
    const ms = extractResetStampMs(body, { naiveResetTimezoneOffset: '+08:00' });
    expect(ms).toBeDefined();
    expect(Math.abs((ms as number) - expected)).toBeLessThan(2000);
  });

  it('带 Z 的戳按 UTC 解析', () => {
    const body = 'reset at 2030-01-01 00:00:00Z';
    const expected = Date.parse('2030-01-01T00:00:00Z') - Date.now();
    const ms = extractResetStampMs(body);
    expect(ms).toBeDefined();
    expect(Math.abs((ms as number) - expected)).toBeLessThan(2000);
  });

  it('中文「将在 … 重置」stamp', () => {
    const body = '您的限额将在 2030-01-01 00:00:00 重置';
    const expected = Date.parse('2030-01-01T00:00:00+08:00') - Date.now();
    const ms = extractResetStampMs(body, { naiveResetTimezoneOffset: '+08:00' });
    expect(ms).toBeDefined();
    expect(Math.abs((ms as number) - expected)).toBeLessThan(2000);
  });

  it('无戳返回 undefined', () => {
    expect(extractResetStampMs('no timestamp here')).toBeUndefined();
    expect(extractResetStampMs(undefined)).toBeUndefined();
  });
});

describe('getHeadersFromError', () => {
  it('从 error.response.headers 提取', () => {
    const error = Object.assign(new Error('x'), { response: { headers: new Headers({ 'retry-after': '2' }) } });
    expect(getRetryAfterMsFromHeaders(getHeadersFromError(error))).toBe(2000);
  });

  it('沿 cause 链向上查找', () => {
    const inner = Object.assign(new Error('inner'), { headers: new Headers({ 'retry-after': '4' }) });
    const outer = Object.assign(new Error('outer'), { cause: inner });
    expect(getRetryAfterMsFromHeaders(getHeadersFromError(outer))).toBe(4000);
  });

  it('无 headers 返回 undefined', () => {
    expect(getHeadersFromError(new Error('plain'))).toBeUndefined();
    expect(getHeadersFromError(undefined)).toBeUndefined();
  });
});
