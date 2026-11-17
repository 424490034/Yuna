/**
 * urlReadSelectorCore 单测：URL 选择器解析与正文切片
 * @jest-environment node
 */

import {
  DEFAULT_URL_TAIL_LINES,
  parseUrlReadTarget,
  sliceUrlBody,
  type UrlReadSelector,
} from '../urlReadSelectorCore';

describe('parseUrlReadTarget', () => {
  it('无选择器时保持 URL 原样', () => {
    expect(parseUrlReadTarget('https://example.com/a/b')).toEqual({
      url: 'https://example.com/a/b',
      selector: { kind: 'none' },
    });
  });

  it('端口不被误判为行号', () => {
    expect(parseUrlReadTarget('https://example.com:8080/path')?.selector).toEqual({ kind: 'none' });
  });

  it('无路径的裸端口整体保留为端口（http/https）', () => {
    expect(parseUrlReadTarget('http://localhost:3000')).toEqual({
      url: 'http://localhost:3000',
      selector: { kind: 'none' },
    });
    expect(parseUrlReadTarget('https://example.com:8080')).toEqual({
      url: 'https://example.com:8080',
      selector: { kind: 'none' },
    });
  });

  it('带路径的端口仍为端口，路径后的选择器正常解析', () => {
    expect(parseUrlReadTarget('http://localhost:3000/api')?.selector).toEqual({ kind: 'none' });
    const parsed = parseUrlReadTarget('https://example.com:8080/p:10-20');
    expect(parsed?.url).toBe('https://example.com:8080/p');
    expect(parsed?.selector).toEqual({
      kind: 'lines',
      ranges: [{ startLine: 10, endLine: 20 }],
      raw: false,
    });
  });

  it('IPv6 authority 内的冒号不被当作选择器', () => {
    expect(parseUrlReadTarget('http://[::1]:8080')?.selector).toEqual({ kind: 'none' });
    const parsed = parseUrlReadTarget('http://[::1]:8080/p:10-20');
    expect(parsed?.url).toBe('http://[::1]:8080/p');
    expect(parsed?.selector).toEqual({
      kind: 'lines',
      ranges: [{ startLine: 10, endLine: 20 }],
      raw: false,
    });
  });

  it('路径后的裸行号 `:3000` 与真实行范围 `:10-20` 互不冲突', () => {
    const bare = parseUrlReadTarget('http://localhost/:3000');
    expect(bare?.url).toBe('http://localhost/');
    expect(bare?.selector).toEqual({
      kind: 'lines',
      ranges: [{ startLine: 3000 }],
      raw: false,
    });
    const ranged = parseUrlReadTarget('http://localhost:3000/p:10-20');
    expect(ranged?.url).toBe('http://localhost:3000/p');
    expect(ranged?.selector).toEqual({
      kind: 'lines',
      ranges: [{ startLine: 10, endLine: 20 }],
      raw: false,
    });
  });

  it('尾斜杠后的裸行号解析为起始行', () => {
    const parsed = parseUrlReadTarget('https://example.com/:80');
    expect(parsed?.url).toBe('https://example.com/');
    expect(parsed?.selector).toEqual({ kind: 'lines', ranges: [{ startLine: 80 }], raw: false });
  });

  it('解析区间 / 计数 / 逗号列表', () => {
    expect(parseUrlReadTarget('https://example.com/p:10-20')?.selector).toEqual({
      kind: 'lines',
      ranges: [{ startLine: 10, endLine: 20 }],
      raw: false,
    });
    expect(parseUrlReadTarget('https://example.com/p:10+5')?.selector).toEqual({
      kind: 'lines',
      ranges: [{ startLine: 10, endLine: 14 }],
      raw: false,
    });
    expect(parseUrlReadTarget('https://example.com/p:3,8-9')?.selector).toEqual({
      kind: 'lines',
      ranges: [
        { startLine: 3, endLine: 3 },
        { startLine: 8, endLine: 9 },
      ],
      raw: false,
    });
  });

  it('解析 raw / tail / -N', () => {
    expect(parseUrlReadTarget('https://example.com/p:raw')?.selector).toEqual({ kind: 'raw' });
    expect(parseUrlReadTarget('https://example.com/p:tail')?.selector).toEqual({
      kind: 'tail',
      count: DEFAULT_URL_TAIL_LINES,
      raw: false,
    });
    expect(parseUrlReadTarget('https://example.com/p:tail-40')?.selector).toEqual({
      kind: 'tail',
      count: 40,
      raw: false,
    });
    expect(parseUrlReadTarget('https://example.com/p:-40')?.selector).toEqual({
      kind: 'tail',
      count: 40,
      raw: false,
    });
  });

  it('raw 与行范围组合', () => {
    expect(parseUrlReadTarget('https://example.com/p:raw:10-20')?.selector).toEqual({
      kind: 'lines',
      ranges: [{ startLine: 10, endLine: 20 }],
      raw: true,
    });
    expect(parseUrlReadTarget('https://example.com/p:10-20:raw')?.selector).toEqual({
      kind: 'lines',
      ranges: [{ startLine: 10, endLine: 20 }],
      raw: true,
    });
  });
});

describe('sliceUrlBody', () => {
  const body = Array.from({ length: 10 }, (_, index) => `line${index + 1}`).join('\n');

  it('none 返回整段', () => {
    expect(sliceUrlBody(body, { kind: 'none' }).text).toBe(body);
  });

  it('区间切片保留原行内容', () => {
    const selector: UrlReadSelector = {
      kind: 'lines',
      ranges: [{ startLine: 3, endLine: 5 }],
      raw: false,
    };
    expect(sliceUrlBody(body, selector).text).toBe('line3\nline4\nline5');
  });

  it('起始行到末尾', () => {
    const selector: UrlReadSelector = { kind: 'lines', ranges: [{ startLine: 9 }], raw: false };
    expect(sliceUrlBody(body, selector).text).toBe('line9\nline10');
  });

  it('tail 取末尾 N 行', () => {
    const selector: UrlReadSelector = { kind: 'tail', count: 2, raw: false };
    expect(sliceUrlBody(body, selector).text).toBe('line9\nline10');
  });

  it('多段范围合并后保持顺序', () => {
    const selector: UrlReadSelector = {
      kind: 'lines',
      ranges: [
        { startLine: 1, endLine: 2 },
        { startLine: 8 },
      ],
      raw: false,
    };
    expect(sliceUrlBody(body, selector).text).toBe('line1\nline2\nline8\nline9\nline10');
  });
});
