/**
 * Feed 发现与解析测试 — alternate 链接识别与 RSS/Atom 转 Markdown（无真实网络）
 * @jest-environment node
 */
import { isFeedDocument, parseAlternateLinks, parseFeedToMarkdown } from '../feedCore';

describe('parseAlternateLinks alternate 链接发现', () => {
  it('识别页面自带的订阅链接并解析为绝对地址', () => {
    const html = [
      '<html><head>',
      '<link rel="alternate" type="application/rss+xml" href="/blog/post/feed.xml">',
      '<link rel="alternate" type="text/markdown" href="/blog/post.md">',
      '</head><body></body></html>',
    ].join('');
    const links = parseAlternateLinks(html, 'https://example.com/blog/post');
    expect(links).toEqual([
      { href: 'https://example.com/blog/post/feed.xml', kind: 'feed' },
      { href: 'https://example.com/blog/post.md', kind: 'markdown' },
    ]);
  });

  it('跳过站点级订阅与无关页面链接', () => {
    const html = [
      '<head>',
      '<link rel="alternate" type="application/rss+xml" href="/feed/">',
      '<link rel="alternate" type="application/rss+xml" href="/other/feed.xml">',
      '</head>',
    ].join('');
    expect(parseAlternateLinks(html, 'https://example.com/blog/post')).toEqual([]);
  });
});

describe('isFeedDocument 订阅源判定', () => {
  it('按 Content-Type 判定', () => {
    expect(isFeedDocument('application/rss+xml', '')).toBe(true);
    expect(isFeedDocument('application/atom+xml', '')).toBe(true);
    expect(isFeedDocument('text/html', '<html></html>')).toBe(false);
  });

  it('按正文特征判定', () => {
    expect(isFeedDocument('application/xml', '<rss version="2.0"></rss>')).toBe(true);
    expect(isFeedDocument('application/xml', '<feed xmlns="http://www.w3.org/2005/Atom"></feed>')).toBe(true);
  });
});

describe('parseFeedToMarkdown RSS/Atom 解析', () => {
  it('解析 RSS 条目、CDATA 摘要与发布日期', () => {
    const rss = [
      '<rss version="2.0"><channel><title>Tech Blog</title>',
      '<item><title>First Post</title><link>https://example.com/1</link>',
      '<pubDate>Mon, 01 Jan 2024 00:00:00 GMT</pubDate>',
      '<description><![CDATA[<p>Hello <b>world</b></p>]]></description></item>',
      '</channel></rss>',
    ].join('');
    const markdown = parseFeedToMarkdown(rss);
    expect(markdown).toContain('# Tech Blog');
    expect(markdown).toContain('## First Post');
    expect(markdown).toContain('Hello world');
    expect(markdown).toContain('[Read more](https://example.com/1)');
  });

  it('解析 Atom 条目并读取 link href', () => {
    const atom = [
      '<feed xmlns="http://www.w3.org/2005/Atom"><title>Atom Blog</title>',
      '<entry><title>Entry One</title><link href="https://example.com/a"/>',
      '<updated>2024-01-01T00:00:00Z</updated><summary>Summary text</summary></entry>',
      '</feed>',
    ].join('');
    const markdown = parseFeedToMarkdown(atom);
    expect(markdown).toContain('# Atom Blog');
    expect(markdown).toContain('## Entry One');
    expect(markdown).toContain('[Read more](https://example.com/a)');
  });

  it('非订阅内容返回 null', () => {
    expect(parseFeedToMarkdown('<html><body>not a feed</body></html>')).toBeNull();
  });
});
