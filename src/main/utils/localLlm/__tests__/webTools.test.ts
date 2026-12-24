/**
 * 网页工具测试：HTML 抽取、地址判断、DuckDuckGo 解析与禁用状态。
 * @jest-environment node
 */
import { decodeEntities, htmlTitle, htmlToText } from '../webHtml';
import { fetchUrlTool, isPrivateAddress, parseDuckDuckGo, runWebTool, webSearchTool } from '../webTools';
import { DEFAULT_WEB_SETTINGS } from '../../../../shared/localLlm/web';

describe('webTools', () => {
  it('解码实体并抽取 HTML 文本', () => {
    expect(decodeEntities('a &amp; b &#65; &#x42;')).toBe('a & b A B');
    expect(htmlTitle('<html><title>Hello &amp; world</title></html>')).toBe('Hello & world');
    const text = htmlToText('<html><head><style>x</style></head><body><h1>T</h1><p>Hello <b>world</b></p><script>bad()</script></body></html>');
    expect(text).toContain('# T');
    expect(text).toContain('Hello world');
    expect(text).not.toContain('bad()');
  });

  it('判断私有地址', () => {
    expect(isPrivateAddress('127.0.0.1')).toBe(true);
    expect(isPrivateAddress('192.168.1.5')).toBe(true);
    expect(isPrivateAddress('8.8.8.8')).toBe(false);
    expect(isPrivateAddress('::1')).toBe(true);
  });

  it('解析 DuckDuckGo 结果页', () => {
    const html =
      '<div class="result"><a class="result__a" href="https://example.com/x">Example</a><a class="result__snippet">Snip &amp; text</a></div>';
    expect(parseDuckDuckGo(html, 5)).toEqual([
      { title: 'Example', url: 'https://example.com/x', snippet: 'Snip & text' },
    ]);
  });

  it('工具关闭时返回错误，非法地址报错', async () => {
    const deps = { settings: () => DEFAULT_WEB_SETTINGS, braveKey: () => null };
    expect((await runWebTool('web_search', { query: 'x' }, deps))?.isError).toBe(true);
    expect(runWebTool('other', {}, deps)).toBeNull();
    expect((await fetchUrlTool({ url: 'ftp://x' }, deps)).isError).toBe(true);
    expect((await webSearchTool({}, deps)).isError).toBe(true);
  });
});
