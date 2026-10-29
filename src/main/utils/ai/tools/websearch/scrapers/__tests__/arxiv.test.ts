/**
 * @jest-environment node
 */
// info arXiv 抓取器测试:URL 匹配 + Atom 解析

import { arxivScraper } from '../arxiv';
import { createRoutedFetch, errorResponse, jsonResponse } from './helpers';

// info 构造最小 Atom feed fixture
const atomFeed = `<?xml version="1.0" encoding="UTF-8"?>
<feed xmlns="http://www.w3.org/2005/Atom">
  <entry>
    <title>Attention Is All You Need</title>
    <summary>We propose a new simple network architecture, the Transformer.</summary>
    <author><name>Ashish Vaswani</name></author>
    <author><name>Noam Shazeer</name></author>
    <published>2017-06-12T17:57:34Z</published>
    <category term="cs.CL"/>
    <category term="cs.LG"/>
  </entry>
</feed>`;

describe('arxiv 抓取器', () => {
  it('命中 arxiv.org 域名并解析 Atom 摘要', async () => {
    // info 注入静态路由
    const fetchImpl = createRoutedFetch({
      'https://export.arxiv.org/api/query?id_list=1706.03762': jsonResponse(atomFeed),
    });

    const result = await arxivScraper.scrape('https://arxiv.org/abs/1706.03762', { fetchImpl });

    // info 断言标题与关键字段
    expect(result.title).toBe('Attention Is All You Need');
    expect(result.content).toContain('Transformer');
    expect(result.content).toContain('Ashish Vaswani');
    expect(result.content).toContain('cs.CL');
    expect(result.url).toBe('https://arxiv.org/abs/1706.03762');
    expect(result.fetchedAt).toBeTruthy();
  });

  it('支持 /pdf/ 路径提取论文 ID', async () => {
    // info 注入静态路由
    const fetchImpl = createRoutedFetch({
      'https://export.arxiv.org/api/query?id_list=1706.03762': jsonResponse(atomFeed),
    });

    const result = await arxivScraper.scrape('https://arxiv.org/pdf/1706.03762.pdf', { fetchImpl });

    expect(result.title).toBe('Attention Is All You Need');
  });

  it('API 失败时抛出错误', async () => {
    // info 注入 500 响应
    const fetchImpl = createRoutedFetch({
      'https://export.arxiv.org/api/query?id_list=404.04040': errorResponse(500),
    });

    await expect(
      arxivScraper.scrape('https://arxiv.org/abs/404.04040', { fetchImpl }),
    ).rejects.toThrow();
  });

  it('非 arxiv 域名直接拒绝', async () => {
    await expect(
      arxivScraper.scrape('https://example.com/abs/1706.03762', {
        fetchImpl: createRoutedFetch({}),
      }),
    ).rejects.toThrow('arXiv');
  });
});
