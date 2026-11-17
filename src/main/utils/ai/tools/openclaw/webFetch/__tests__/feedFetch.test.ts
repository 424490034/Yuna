/**
 * WebFetch 订阅源识别测试 — 直接响应与 alternate 链接发现（抓取函数注入，无真实网络）
 * @jest-environment node
 */
import { resolveFeedContent } from '../feedFetch';

// RSS 订阅正文
const RSS = [
  '<rss version="2.0"><channel><title>Blog</title>',
  '<item><title>Post</title><link>https://example.com/post</link>',
  '<description>Post summary</description></item>',
  '</channel></rss>',
].join('');

describe('resolveFeedContent 订阅源解析', () => {
  it('响应本身为 RSS 时直接转为 Markdown', async () => {
    const result = await resolveFeedContent({
      html: RSS,
      url: 'https://example.com/feed.xml',
      contentType: 'application/rss+xml',
      timeoutSeconds: 5,
    });
    expect(result?.title).toBe('Blog');
    expect(result?.kind).toBe('feed');
    expect(result?.text).toContain('## Post');
    expect(result?.sourceUrl).toBe('https://example.com/feed.xml');
  });

  it('页面声明 alternate 订阅链接时抓取并解析', async () => {
    const html = [
      '<html><head>',
      '<link rel="alternate" type="application/rss+xml" href="/blog/post/feed.xml">',
      '</head><body>post</body></html>',
    ].join('');
    const fetcher = jest.fn(async () => RSS);
    const result = await resolveFeedContent({
      html,
      url: 'https://example.com/blog/post',
      contentType: 'text/html',
      timeoutSeconds: 5,
      fetcher,
    });
    expect(fetcher).toHaveBeenCalledWith('https://example.com/blog/post/feed.xml', 5);
    expect(result?.text).toContain('## Post');
    expect(result?.sourceUrl).toBe('https://example.com/blog/post/feed.xml');
  });

  it('页面声明 markdown alternate 时优先抓取并返回 markdown', async () => {
    const html = [
      '<html><head>',
      '<link rel="alternate" type="text/markdown" href="/blog/post.md">',
      '<link rel="alternate" type="application/rss+xml" href="/blog/post/feed.xml">',
      '</head><body>post</body></html>',
    ].join('');
    const fetcher = jest.fn(async (url: string) =>
      url.endsWith('.md')
        ? `# Markdown 原文\n\n${'正文内容足够长，可直接阅读。'.repeat(10)}`
        : RSS,
    );
    const result = await resolveFeedContent({
      html,
      url: 'https://example.com/blog/post',
      contentType: 'text/html',
      timeoutSeconds: 5,
      fetcher,
    });
    expect(fetcher).toHaveBeenCalledWith('https://example.com/blog/post.md', 5);
    expect(result?.kind).toBe('markdown');
    expect(result?.text).toContain('Markdown 原文');
    expect(result?.sourceUrl).toBe('https://example.com/blog/post.md');
  });

  it('markdown alternate 内容过短或为 HTML 时回退订阅链', async () => {
    const html = [
      '<html><head>',
      '<link rel="alternate" type="text/markdown" href="/blog/post.md">',
      '<link rel="alternate" type="application/rss+xml" href="/blog/post/feed.xml">',
      '</head><body>post</body></html>',
    ].join('');
    const fetcher = jest.fn(async (url: string) =>
      url.endsWith('.md') ? '<html><body>导航页</body></html>' : RSS,
    );
    const result = await resolveFeedContent({
      html,
      url: 'https://example.com/blog/post',
      contentType: 'text/html',
      timeoutSeconds: 5,
      fetcher,
    });
    expect(result?.kind).toBe('feed');
    expect(result?.text).toContain('## Post');
  });

  it('订阅链接抓取失败时返回 null，交回原有正文提取', async () => {
    const html = [
      '<html><head>',
      '<link rel="alternate" type="application/rss+xml" href="/blog/post/feed.xml">',
      '</head><body>post</body></html>',
    ].join('');
    const result = await resolveFeedContent({
      html,
      url: 'https://example.com/blog/post',
      contentType: 'text/html',
      timeoutSeconds: 5,
      fetcher: async () => Promise.reject(new Error('network down')),
    });
    expect(result).toBeNull();
  });

  it('普通 HTML 无订阅链接时返回 null', async () => {
    const result = await resolveFeedContent({
      html: '<html><head><title>Page</title></head><body>content</body></html>',
      url: 'https://example.com/page',
      contentType: 'text/html',
      timeoutSeconds: 5,
    });
    expect(result).toBeNull();
  });
});
