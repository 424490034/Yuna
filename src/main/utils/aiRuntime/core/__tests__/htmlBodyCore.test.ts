/**
 * HTML 错误页摘要单测。
 *
 * 覆盖：按 content-type 与文档头识别 HTML、优先取 title、剥离脚本样式噪声、
 * 非 HTML 返回 undefined。
 */

import { isHtmlErrorBody, summarizeHtmlErrorBody } from '../htmlBodyCore';

const CF_524_HTML = [
  '<!DOCTYPE html>',
  '<html>',
  '<head>',
  '<title>api.example.com | 524: A timeout occurred</title>',
  '<style>body{font-family:sans-serif}</style>',
  '</head>',
  '<body>',
  '<script>window.__cf = { token: "abc" };</script>',
  '<h1>A timeout occurred</h1>',
  '</body>',
  '</html>',
].join('\n');

describe('isHtmlErrorBody', () => {
  it('content-type 含 text/html 即判定为 HTML', () => {
    expect(isHtmlErrorBody('plain', 'text/html; charset=utf-8')).toBe(true);
  });

  it('以文档头开头的正文判定为 HTML', () => {
    expect(isHtmlErrorBody('<!DOCTYPE html><html></html>')).toBe(true);
    expect(isHtmlErrorBody('  <html><body></body></html>')).toBe(true);
  });

  it('普通 JSON 或空正文不是 HTML', () => {
    expect(isHtmlErrorBody('{"error":"x"}')).toBe(false);
    expect(isHtmlErrorBody('')).toBe(false);
    expect(isHtmlErrorBody('error message')).toBe(false);
  });
});

describe('summarizeHtmlErrorBody', () => {
  it('优先提取 title 作为单行摘要', () => {
    expect(summarizeHtmlErrorBody(CF_524_HTML, 524, 'text/html')).toBe(
      'api.example.com | 524: A timeout occurred',
    );
  });

  it('无 title 时剥离脚本/样式后取正文', () => {
    const body = '<html><body><style>a{}</style><script>x()</script><p>网关繁忙</p></body></html>';
    const summary = summarizeHtmlErrorBody(body, 520, 'text/html');
    expect(summary).toBe('网关繁忙');
  });

  it('非 HTML 正文返回 undefined', () => {
    expect(summarizeHtmlErrorBody('{"error":"x"}', 500, 'application/json')).toBeUndefined();
  });

  it('无正文可用时回落到状态说明', () => {
    expect(summarizeHtmlErrorBody('<!DOCTYPE html><html></html>', 524, 'text/html')).toBe(
      'HTTP 524 HTML error page',
    );
  });
});
