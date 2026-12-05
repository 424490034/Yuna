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

  it('retry-after 支持 asctime（无时区按 GMT）', () => {
    const target = new Date(Date.now() + 30_000);
    const asctime = toAsctime(target);
    const delay = getRetryAfterMsFromHeaders(new Headers({ 'retry-after': asctime }));
    expect(delay).toBeGreaterThan(20_000);
    expect(delay).toBeLessThanOrEqual(30_000);
  });

  it('retry-after 支持 RFC 850 两位数年份', () => {
    const target = new Date(Date.now() + 30_000);
    const rfc850 = toRfc850(target);
    const delay = getRetryAfterMsFromHeaders(new Headers({ 'retry-after': rfc850 }));
    expect(delay).toBeGreaterThan(20_000);
    expect(delay).toBeLessThanOrEqual(30_000);
  });

  it('已经过去的 HTTP-date 钳制为 undefined', () => {
    expect(getRetryAfterMsFromHeaders(new Headers({ 'retry-after': 'Sun Nov  6 08:49:37 1994' }))).toBeUndefined();
  });

  it('普通对象头大小写不敏感', () => {
    expect(getRetryAfterMsFromHeaders({ 'Retry-After-Ms': '1500' })).toBe(1500);
  });

  it('无信号返回 undefined', () => {
    expect(getRetryAfterMsFromHeaders(new Headers())).toBeUndefined();
    expect(getRetryAfterMsFromHeaders(undefined)).toBeUndefined();
  });
});

/** 构造 asctime 格式（周几 月 日 时:分:秒 年，无时区） */
function toAsctime(date: Date): string {
  const days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const day = String(date.getUTCDate()).padStart(2, ' ');
  const time = date.toISOString().slice(11, 19);
  return `${days[date.getUTCDay()]} ${months[date.getUTCMonth()]} ${day} ${time} ${date.getUTCFullYear()}`;
}

/** 构造 RFC 850 格式（星期全名, DD-Mon-YY HH:MM:SS GMT） */
function toRfc850(date: Date): string {
  const days = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const day = String(date.getUTCDate()).padStart(2, '0');
  const year = String(date.getUTCFullYear()).slice(-2);
  const time = date.toISOString().slice(11, 19);
  return `${days[date.getUTCDay()]}, ${day}-${months[date.getUTCMonth()]}-${year} ${time} GMT`;
}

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

  it('标签化 body 值支持秒数与 ISO-8601', () => {
    expect(extractResetStampMs('{"retry-after":"5"}')).toBeGreaterThan(4000);
    const future = new Date(Date.now() + 30_000).toISOString();
    const ms = extractResetStampMs(`{"retry-after":"${future}"}`);
    expect(ms).toBeDefined();
    expect(ms as number).toBeGreaterThan(20_000);
  });

  it('rests until 与独立 ISO 时间戳可解析', () => {
    const future = new Date(Date.now() + 30_000).toISOString();
    const rests = extractResetStampMs(`quota rests until ${future}`);
    expect(rests).toBeDefined();
    expect(rests as number).toBeGreaterThan(20_000);
    const iso = extractResetStampMs(`limit info: ${future}`);
    expect(iso).toBeDefined();
    expect(iso as number).toBeGreaterThan(20_000);
  });

  it('负值/过期 body 值钳制为 undefined', () => {
    expect(extractResetStampMs('{"retry-after":"-3"}')).toBeUndefined();
    expect(extractResetStampMs('{"retry-after":"1994-11-06T08:49:37Z"}')).toBeUndefined();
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
