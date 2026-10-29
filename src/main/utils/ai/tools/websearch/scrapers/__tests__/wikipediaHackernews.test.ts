/**
 * @jest-environment node
 */
// info Wikipedia/Hacker News 抓取器测试:URL 匹配 + 内容解析

import { wikipediaScraper, parseWikipediaTarget } from '../wikipedia';
import { hackerNewsScraper, extractHackerNewsItemId } from '../hackernews';
import { createRoutedFetch, errorResponse, htmlResponse, jsonResponse } from './helpers';

// info Wikipedia REST summary fixture
const wikiSummary = JSON.stringify({
  title: 'TypeScript',
  description: 'Programming language',
  extract: 'TypeScript is a free and open-source language.',
});

// info Wikipedia mobile-html fixture
const wikiMobileHtml = `<html><body>
<section><h2>History</h2><p>TypeScript was first released in 2012 by Microsoft.</p><p>Short.</p></section>
<section><h2>References</h2><p>should be skipped</p></section>
</body></html>`;

// info HN Algolia item fixture
const hnItem = JSON.stringify({
  id: 100,
  title: 'Show HN: My side project',
  url: 'https://example.com',
  author: 'hnuser',
  points: 120,
  text: '',
  children: [
    { id: 101, author: 'coder1', text: 'Nice work, <i>impressive</i>.', children: [] },
  ],
});

describe('wikipedia 抓取器', () => {
  it('命中 wikipedia.org 并拼接摘要与正文', async () => {
    // info 注入静态路由
    const fetchImpl = createRoutedFetch({
      'https://en.wikipedia.org/api/rest_v1/page/summary/TypeScript': jsonResponse(wikiSummary),
      'https://en.wikipedia.org/api/rest_v1/page/mobile-html/TypeScript': htmlResponse(wikiMobileHtml),
    });

    const result = await wikipediaScraper.scrape('https://en.wikipedia.org/wiki/TypeScript', { fetchImpl });

    // info 断言摘要与正文段落
    expect(result.title).toBe('TypeScript');
    expect(result.content).toContain('free and open-source language');
    expect(result.content).toContain('## History');
    expect(result.content).toContain('released in 2012');
    expect(result.content).not.toContain('should be skipped');
  });

  it('摘要失败时降级为仅正文', async () => {
    // info summary 500、mobile-html 正常
    const fetchImpl = createRoutedFetch({
      'https://en.wikipedia.org/api/rest_v1/page/summary/TypeScript': errorResponse(500),
      'https://en.wikipedia.org/api/rest_v1/page/mobile-html/TypeScript': htmlResponse(wikiMobileHtml),
    });

    const result = await wikipediaScraper.scrape('https://en.wikipedia.org/wiki/TypeScript', { fetchImpl });

    expect(result.title).toBe('TypeScript');
    expect(result.content).toContain('released in 2012');
  });

  it('定位解析拒绝非 wiki 路径与域名', () => {
    expect(parseWikipediaTarget('https://en.wikipedia.org/wiki/TypeScript')).toEqual({
      lang: 'en',
      title: 'TypeScript',
    });
    expect(parseWikipediaTarget('https://en.wikipedia.org/w/index.php')).toBeNull();
    expect(parseWikipediaTarget('https://zh.m.wikipedia.org/wiki/X')).toBeNull();
  });
});

describe('hackernews 抓取器', () => {
  it('命中 news.ycombinator.com 并解析条目与评论', async () => {
    // info 注入静态路由
    const fetchImpl = createRoutedFetch({
      'https://hn.algolia.com/api/v1/items/100': jsonResponse(hnItem),
    });

    const result = await hackerNewsScraper.scrape(
      'https://news.ycombinator.com/item?id=100',
      { fetchImpl },
    );

    // info 断言标题、分数与评论
    expect(result.title).toBe('Show HN: My side project');
    expect(result.content).toContain('120');
    expect(result.content).toContain('coder1');
    expect(result.content).toContain('impressive');
  });

  it('条目 ID 提取拒绝非法参数', () => {
    expect(extractHackerNewsItemId('https://news.ycombinator.com/item?id=999')).toBe('999');
    expect(extractHackerNewsItemId('https://news.ycombinator.com/item?id=abc')).toBeNull();
    expect(extractHackerNewsItemId('https://news.ycombinator.com/jobs')).toBeNull();
  });

  it('Algolia 失败时抛出错误', async () => {
    // info 注入 500 响应
    const fetchImpl = createRoutedFetch({
      'https://hn.algolia.com/api/v1/items/1': errorResponse(500),
    });

    await expect(
      hackerNewsScraper.scrape('https://news.ycombinator.com/item?id=1', { fetchImpl }),
    ).rejects.toThrow();
  });
});
