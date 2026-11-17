/**
 * 反爬墙识别的纯函数测试，全部使用本地样例，不访问网络
 */
import { detectBotWall, detectRenderedWall } from '../botWallCore';

// 构造较大的正常文章正文
function articleBody(text: string): string {
  return `<html><head><title>Example Article</title></head><body><article><p>${text}</p><p>${'content '.repeat(400)}</p></article></body></html>`;
}

describe('detectBotWall', () => {
  it('正常 200 文章即使提到 captcha/cloudflare 也不误判', () => {
    const result = detectBotWall({
      status: 200,
      contentType: 'text/html; charset=utf-8',
      body: articleBody('We discuss captcha and Cloudflare challenge pages here.'),
    });
    expect(result.blocked).toBe(false);
    expect(result.kind).toBe('none');
  });

  it('正常 200 长文标题含 Access Denied 不误判', () => {
    const body = `<html><head><title>Access Denied: a history</title></head><body><article><p>${'essay '.repeat(800)}</p></article></body></html>`;
    const result = detectBotWall({
      status: 200,
      contentType: 'text/html',
      body,
    });
    expect(result.blocked).toBe(false);
  });

  it('2xx 短页仅有通用短语不判墙', () => {
    const bodies = [
      '<html><head><title>Access Denied: a history</title></head><body><p>Short abstract.</p></body></html>',
      '<html><head><title>Security check notes</title></head><body><p>Short abstract.</p></body></html>',
      '<html><head><title>One more step to publish</title></head><body><p>Short abstract.</p></body></html>',
    ];
    for (const body of bodies) {
      const result = detectBotWall({
        status: 200,
        contentType: 'text/html',
        body,
      });
      expect(result.blocked).toBe(false);
    }
  });

  it('2xx 短页带挑战脚本特征才判墙', () => {
    const result = detectBotWall({
      status: 200,
      contentType: 'text/html',
      body: '<html><head><title>Access Denied: a history</title></head><body><p>Short abstract.</p><script src="/cdn-cgi/challenge-platform/h/b/orchestrate/chl_page/v1"></script></body></html>',
    });
    expect(result.blocked).toBe(true);
    expect(result.kind).toBe('challenge');
  });

  it('2xx 短页带 captcha 资源才判墙', () => {
    const result = detectBotWall({
      status: 200,
      contentType: 'text/html',
      body: '<html><head><title>Security check</title></head><body><p>Short abstract.</p><script src="https://ct.captcha-delivery.com/i.js"></script></body></html>',
    });
    expect(result.blocked).toBe(true);
    expect(result.kind).toBe('challenge');
  });

  it('cf-mitigated challenge 响应头命中 Cloudflare', () => {
    const result = detectBotWall({
      status: 200,
      contentType: 'text/html',
      headers: { 'CF-Mitigated': 'challenge' },
      body: '<html><body>checking</body></html>',
    });
    expect(result.blocked).toBe(true);
    expect(result.vendor).toBe('Cloudflare');
    expect(result.kind).toBe('challenge');
  });

  it('js_challenge 输入框命中 JavaScript challenge', () => {
    const result = detectBotWall({
      status: 200,
      contentType: 'text/html',
      body: '<html><body><form><input name="js_challenge" value="1"></form></body></html>',
    });
    expect(result.blocked).toBe(true);
    expect(result.vendor).toBe('JavaScript challenge');
  });

  it('template 或注释内的 js_challenge 不命中', () => {
    const run = (body: string) =>
      detectBotWall({ status: 200, contentType: 'text/html', body }).blocked;
    expect(
      run('<html><body><template><input name="js_challenge"></template><p>ok</p></body></html>'),
    ).toBe(false);
    expect(
      run('<html><body><!-- <input name="js_challenge"> --><p>ok</p></body></html>'),
    ).toBe(false);
  });

  it('403 页面带 Cloudflare 标记命中', () => {
    const result = detectBotWall({
      status: 403,
      contentType: 'text/html',
      body: '<html><body><script>window._cf_chl_opt={}</script></body></html>',
    });
    expect(result.blocked).toBe(true);
    expect(result.vendor).toBe('Cloudflare');
    expect(result.switchSource).toBe(true);
  });

  it('403 普通 nginx 页面按状态码识别为不可访问', () => {
    const result = detectBotWall({
      status: 403,
      contentType: 'text/html',
      body: '<html><body><h1>403 Forbidden</h1></body></html>',
    });
    expect(result.blocked).toBe(true);
    expect(result.kind).toBe('forbidden');
    expect(result.reason).toBe('http:403');
  });

  it('429 识别为限流并解析 Retry-After', () => {
    const result = detectBotWall({
      status: 429,
      contentType: 'text/html',
      headers: { 'retry-after': '7' },
      body: '<html><body>too many requests</body></html>',
    });
    expect(result.blocked).toBe(true);
    expect(result.kind).toBe('rate_limit');
    expect(result.retryAfterMs).toBe(7000);
  });

  it('503 解析 Retry-After 并限制在 10 秒内', () => {
    const result = detectBotWall({
      status: 503,
      contentType: 'text/html',
      headers: { 'retry-after': '60' },
      body: '<html><body>service unavailable</body></html>',
    });
    expect(result.blocked).toBe(true);
    expect(result.retryAfterMs).toBe(10_000);
  });

  it('503 带 DataDome 标记命中对应厂商', () => {
    const result = detectBotWall({
      status: 503,
      contentType: 'text/html',
      body: '<html><body><script src="https://ct.captcha-delivery.com/i.js"></script></body></html>',
    });
    expect(result.blocked).toBe(true);
    expect(result.vendor).toBe('DataDome');
  });

  it('404 不按墙处理', () => {
    const result = detectBotWall({
      status: 404,
      contentType: 'text/html',
      body: '<html><body>not found</body></html>',
    });
    expect(result.blocked).toBe(false);
  });

  it('非 HTML 的 403 JSON 不按墙处理', () => {
    const result = detectBotWall({
      status: 403,
      contentType: 'application/json',
      body: '{"error":"forbidden"}',
    });
    expect(result.blocked).toBe(false);
  });

  it('200 短挑战标题且带脚本特征命中，长文不命中', () => {
    const short = detectBotWall({
      status: 200,
      contentType: 'text/html',
      body: '<html><head><title>Just a moment...</title></head><body>Checking your browser<script>window._cf_chl_opt={}</script></body></html>',
    });
    expect(short.blocked).toBe(true);
    const long = detectBotWall({
      status: 200,
      contentType: 'text/html',
      body: `<html><head><title>Just a moment...</title></head><body>${'story '.repeat(1200)}<script>window._cf_chl_opt={}</script></body></html>`,
    });
    expect(long.blocked).toBe(false);
  });

  it('200 短挑战标题但无专用信号不判墙', () => {
    const result = detectBotWall({
      status: 200,
      contentType: 'text/html',
      body: '<html><head><title>Just a moment...</title></head><body>Checking your browser</body></html>',
    });
    expect(result.blocked).toBe(false);
  });
});

describe('detectRenderedWall', () => {
  it('短文本验证页命中', () => {
    const result = detectRenderedWall({ text: 'Verify you are human before continuing.' });
    expect(result.blocked).toBe(true);
    expect(result.reason).toContain('rendered');
  });

  it('长文正文包含验证短语不误判', () => {
    const result = detectRenderedWall({
      text: `A long article about bots. ${'verify you are human '.repeat(400)}`,
    });
    expect(result.blocked).toBe(false);
  });

  it('普通短文本不误判', () => {
    const result = detectRenderedWall({ text: 'Hello world' });
    expect(result.blocked).toBe(false);
  });
});
