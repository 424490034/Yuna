/**
 * @jest-environment node
 */
// info 注册表测试:匹配路由、专用抓取、降级路径与批量入口

import { matchScraper, scrapeUrls, scraperRegistry } from '../registry';
import { defaultFetchImpl } from '../utils';
import type { FetchImpl, ScrapeHttpResponse } from '../types';
import { createRoutedFetch, htmlResponse, jsonResponse } from './helpers';

// info 构造静态失败响应
function failResponse(status: number): ScrapeHttpResponse {
  return { ok: false, status, headers: { get: () => null }, text: async () => '' };
}

describe('matchScraper', () => {
  it('按域名路由到对应抓取器', () => {
    expect(matchScraper('https://arxiv.org/abs/1706.03762')?.id).toBe('arxiv');
    expect(matchScraper('https://www.npmjs.com/package/react')?.id).toBe('npm');
    expect(matchScraper('https://pypi.org/project/requests/')?.id).toBe('pypi');
    expect(matchScraper('https://github.com/facebook/react')?.id).toBe('github');
    expect(matchScraper('https://developer.mozilla.org/en-US/docs/Web/x')?.id).toBe('mdn');
    expect(matchScraper('https://stackoverflow.com/questions/1/q')?.id).toBe('stackoverflow');
    expect(matchScraper('https://en.wikipedia.org/wiki/TypeScript')?.id).toBe('wikipedia');
    expect(matchScraper('https://news.ycombinator.com/item?id=1')?.id).toBe('hackernews');
    expect(matchScraper('https://crates.io/crates/serde')?.id).toBe('crates-io');
    expect(matchScraper('https://www.nuget.org/packages/x')?.id).toBe('nuget');
    expect(matchScraper('https://pubmed.ncbi.nlm.nih.gov/123/')?.id).toBe('pubmed');
    expect(matchScraper('https://doi.org/10.1000/x')?.id).toBe('crossref');
    expect(matchScraper('https://www.biorxiv.org/content/10.1101/2024.01.01.1')?.id).toBe('biorxiv');
    expect(matchScraper('https://openlibrary.org/works/OL1W')?.id).toBe('openlibrary');
    expect(matchScraper('https://www.reddit.com/r/x/comments/1/y')?.id).toBe('reddit');
    expect(matchScraper('https://www.youtube.com/watch?v=abc-def-123')?.id).toBe('youtube');
    expect(matchScraper('https://www.semanticscholar.org/paper/x/abc')?.id).toBe('semantic-scholar');
  });

  it('未知域名与非法 URL 返回 null', () => {
    expect(matchScraper('https://example.com/page')).toBeNull();
    expect(matchScraper('not-a-url')).toBeNull();
  });

  it('注册表包含全部 17 个抓取器', () => {
    expect(Object.keys(scraperRegistry)).toHaveLength(17);
  });
});

describe('scrapeUrls', () => {
  it('专用抓取器命中时走站点解析', async () => {
    // info 注入 npm registry 路由
    const fetchImpl = createRoutedFetch({
      'https://registry.npmjs.org/react/latest': jsonResponse(
        JSON.stringify({ name: 'react', version: '18.3.1', description: 'React library' }),
      ),
    });

    const { results, failures } = await scrapeUrls(['https://www.npmjs.com/package/react'], {
      fetchImpl,
    });

    // info 断言成功无失败
    expect(failures).toHaveLength(0);
    expect(results).toHaveLength(1);
    expect(results[0].title).toBe('react');
    expect(results[0].content).toContain('18.3.1');
  });

  it('无匹配抓取器时走通用 HTML 降级抓取', async () => {
    // info 注入通用 HTML 路由
    const genericHtml =
      '<html><head><title>Example Page</title></head><body><h1>Hello</h1><p>World content.</p></body></html>';
    const fetchImpl = createRoutedFetch({
      'https://example.com/page': htmlResponse(genericHtml),
    });

    const { results, failures } = await scrapeUrls(['https://example.com/page'], { fetchImpl });

    // info 断言降级抓取成功
    expect(failures).toHaveLength(0);
    expect(results[0].title).toBe('Example Page');
    expect(results[0].content).toContain('Hello');
  });

  it('专用抓取失败时自动降级通用抓取', async () => {
    // info npm 专用接口 500,原页面正常
    const pageHtml =
      '<html><head><title>React on npm</title></head><body><p>fallback body</p></body></html>';
    const genericFetch = createRoutedFetch({
      'https://www.npmjs.com/package/react': htmlResponse(pageHtml),
    });
    const fetchImpl: FetchImpl = async (url, init) => {
      // info registry 接口返回 500,其余走通用路由
      if (url.startsWith('https://registry.npmjs.org/')) return failResponse(500);
      return genericFetch(url, init);
    };

    const { results, failures } = await scrapeUrls(['https://www.npmjs.com/package/react'], {
      fetchImpl,
    });

    // info 断言降级成功
    expect(failures).toHaveLength(0);
    expect(results[0].title).toBe('React on npm');
  });

  it('全部路径失败时归集 failures', async () => {
    // info 注入 404 响应
    const fetchImpl = createRoutedFetch({
      'https://example.com/gone': failResponse(404),
    });

    const { results, failures } = await scrapeUrls(['https://example.com/gone'], { fetchImpl });

    // info 断言失败归集
    expect(results).toHaveLength(0);
    expect(failures).toHaveLength(1);
    expect(failures[0].url).toBe('https://example.com/gone');
    expect(failures[0].error).toBeTruthy();
  });

  it('多个混合 URL 批量抓取时结果与失败分离', async () => {
    // info 注入 npm 成功路由与 example 失败路由
    const fetchImpl = createRoutedFetch({
      'https://registry.npmjs.org/left-pad/latest': jsonResponse(
        JSON.stringify({ name: 'left-pad', version: '1.3.0' }),
      ),
      'https://example.com/broken': failResponse(500),
    });

    const { results, failures } = await scrapeUrls(
      ['https://www.npmjs.com/package/left-pad', 'https://example.com/broken'],
      { fetchImpl },
    );

    // info 断言分离归集
    expect(results.map((r) => r.title)).toEqual(['left-pad']);
    expect(failures.map((f) => f.url)).toEqual(['https://example.com/broken']);
  });
});

describe('defaultFetchImpl', () => {
  it('默认实现已定义且可调用(类型守卫)', () => {
    expect(typeof defaultFetchImpl).toBe('function');
  });
});
