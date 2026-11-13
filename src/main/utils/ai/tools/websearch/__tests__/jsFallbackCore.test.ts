/**
 * JS 门兜底测试 — 静态优先、反爬墙升级与渲染失败回退（无真实浏览器）
 * @jest-environment node
 */
import {
  fetchHtmlWithJsFallback,
  shouldRenderWithJavaScript,
  type StaticPage,
} from '../jsFallbackCore';

// 构造静态页面
function makePage(html: string, status = 200): StaticPage {
  return { status, html, url: 'https://example.com/search' };
}

describe('shouldRenderWithJavaScript 反爬墙判定', () => {
  it('非 2xx 状态需要 JS 渲染', () => {
    expect(shouldRenderWithJavaScript(makePage('<html>blocked</html>', 403))).toBe(true);
  });

  it('过短正文需要 JS 渲染', () => {
    expect(shouldRenderWithJavaScript(makePage('<html></html>'))).toBe(true);
  });

  it('命中反爬墙特征需要 JS 渲染', () => {
    const html = `<html><body>${'x'.repeat(600)} Enable JavaScript and cookies to continue</body></html>`;
    expect(shouldRenderWithJavaScript(makePage(html))).toBe(true);
  });

  it('正常结果页不做 JS 渲染', () => {
    const html = `<html><body>${'<a href="https://example.com/a">A</a>'.repeat(40)}</body></html>`;
    expect(shouldRenderWithJavaScript(makePage(html))).toBe(false);
  });
});

describe('fetchHtmlWithJsFallback 抓取兜底', () => {
  it('静态抓取成功时直接返回，不调用渲染器', async () => {
    const render = jest.fn();
    const html = `<html><body>${'ok '.repeat(200)}</body></html>`;
    const outcome = await fetchHtmlWithJsFallback({
      url: 'https://example.com/search',
      timeoutMs: 1000,
      fetchStatic: async () => makePage(html),
      renderJs: render,
    });
    expect(outcome.via).toBe('static');
    expect(outcome.page.html).toBe(html);
    expect(render).not.toHaveBeenCalled();
  });

  it('静态抓取失败时切换到 JS 渲染', async () => {
    const outcome = await fetchHtmlWithJsFallback({
      url: 'https://example.com/search',
      timeoutMs: 1000,
      fetchStatic: async () => Promise.reject(new Error('network down')),
      renderJs: async () => makePage('<html><body>rendered</body></html>'),
    });
    expect(outcome.via).toBe('js');
    expect(outcome.page.html).toContain('rendered');
  });

  it('静态页命中反爬墙时切换到 JS 渲染', async () => {
    const outcome = await fetchHtmlWithJsFallback({
      url: 'https://example.com/search',
      timeoutMs: 1000,
      fetchStatic: async () => makePage('<html><body>Enable JavaScript</body></html>'),
      renderJs: async () => makePage('<html><body>rendered</body></html>'),
    });
    expect(outcome.via).toBe('js');
  });

  it('JS 渲染失败时回退静态页面', async () => {
    const staticHtml = `<html><body>${'static '.repeat(100)}</body></html>`;
    const outcome = await fetchHtmlWithJsFallback({
      url: 'https://example.com/search',
      timeoutMs: 1000,
      fetchStatic: async () => makePage(staticHtml),
      renderJs: async () => Promise.reject(new Error('render failed')),
      shouldFallback: () => true,
    });
    expect(outcome.via).toBe('static');
    expect(outcome.page.html).toBe(staticHtml);
  });

  it('静态与 JS 均失败时抛出静态错误', async () => {
    await expect(
      fetchHtmlWithJsFallback({
        url: 'https://example.com/search',
        timeoutMs: 1000,
        fetchStatic: async () => Promise.reject(new Error('network down')),
        renderJs: async () => null,
      }),
    ).rejects.toThrow('network down');
  });
});
