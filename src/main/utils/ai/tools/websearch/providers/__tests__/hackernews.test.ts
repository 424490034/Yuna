/**
 * Hacker News 搜索源测试（站点判定 / 查询映射 / 结果映射 / 失败分类）
 * @jest-environment node
 */
import { parseSearchQuery } from '../../query';
import type { ParsedSearchRequest } from '../types';
import { ProviderSearchError } from '../types';
import { mapHackerNewsHit, parseHackerNewsHit, searchHackerNews } from '../hackernews';
import {
  buildHackerNewsKeywordQuery,
  buildHackerNewsNumericFilters,
  isHackerNewsScopedSites,
  isHackerNewsSite,
} from '../hackernewsQuery';

// 每类命中的模拟响应集合
interface HitFixtures {
  // story 命中列表
  story?: unknown[];
  // comment 命中列表
  comment?: unknown[];
}

// 构造注入 fetch：按 tags 返回对应命中并记录请求 URL
function makeFetch(fixtures: HitFixtures = {}, status = 200) {
  const urls: URL[] = [];
  const fetchImpl = jest.fn(async (input: RequestInfo | URL) => {
    const url = new URL(String(input));
    urls.push(url);
    const kind = url.searchParams.get('tags') === 'comment' ? 'comment' : 'story';
    const body = status === 200 ? { hits: fixtures[kind] ?? [] } : { message: 'rate limited' };
    return new Response(JSON.stringify(body), {
      status,
      headers: { 'Content-Type': 'application/json' },
    });
  });
  return { fetchImpl: fetchImpl as unknown as typeof fetch, urls };
}

// 构造解析后的搜索请求
function makeRequest(query: string, overrides: Partial<ParsedSearchRequest> = {}): ParsedSearchRequest {
  const parsed = parseSearchQuery(query);
  return {
    query,
    parsed,
    sites: parsed.sites,
    excludedSites: parsed.excludedSites,
    after: parsed.after,
    before: parsed.before,
    count: 10,
    timeoutMs: 5000,
    ...overrides,
  };
}

describe('Hacker News 站点判定', () => {
  it('识别裸域名、带路径与带协议头的 HN 站点', () => {
    expect(isHackerNewsSite('news.ycombinator.com')).toBe(true);
    expect(isHackerNewsSite('news.ycombinator.com/item')).toBe(true);
    expect(isHackerNewsSite('www.news.ycombinator.com')).toBe(true);
    expect(isHackerNewsSite('https://news.ycombinator.com/item?id=1')).toBe(true);
  });

  it('拒绝相似域名与非 HN 站点', () => {
    expect(isHackerNewsSite('evilnews.ycombinator.com')).toBe(false);
    expect(isHackerNewsSite('github.com')).toBe(false);
  });

  it('仅当全部 site: 都指向 HN 时判定为 HN 限定', () => {
    expect(isHackerNewsScopedSites(['news.ycombinator.com', 'news.ycombinator.com/item'])).toBe(true);
    expect(isHackerNewsScopedSites(['news.ycombinator.com', 'github.com'])).toBe(false);
    expect(isHackerNewsScopedSites([])).toBe(false);
  });
});

describe('Hacker News 查询映射', () => {
  it('保留引号短语与否定，剔除 site: 与日期约束', () => {
    const parsed = parseSearchQuery(
      '"zig rewrite" -node site:news.ycombinator.com after:2026-10-01 before:2026-10-08',
    );

    expect(buildHackerNewsKeywordQuery(parsed)).toBe('"zig rewrite" -node');
    expect(buildHackerNewsNumericFilters(parsed)).toEqual([
      `created_at_i>=${Date.parse('2026-10-01') / 1000}`,
      `created_at_i<${Date.parse('2026-10-08') / 1000}`,
    ]);
  });

  it('仅含 site: 的查询不产生关键词', () => {
    const parsed = parseSearchQuery('site:news.ycombinator.com');

    expect(buildHackerNewsKeywordQuery(parsed)).toBe('');
    expect(buildHackerNewsNumericFilters(parsed)).toEqual([]);
  });
});

describe('Hacker News 结果映射', () => {
  it('story 映射标题、条目链接与分值/评论/作者/时间摘要', () => {
    const hit = parseHackerNewsHit({
      objectID: '102',
      title: 'Ask HN: Why rewrite?',
      author: 'pg',
      points: 12,
      num_comments: 3,
      created_at: '2026-07-08T10:00:00Z',
      story_text: 'I&#x27;m curious.<p>Why <i>now</i>?',
    });

    expect(mapHackerNewsHit(hit ?? {}, 'story', 'raw query')).toEqual({
      title: 'Ask HN: Why rewrite?',
      url: 'https://news.ycombinator.com/item?id=102',
      content: "12 points, 3 comments, by pg, 2026-07-08T10:00:00Z — I'm curious. Why now?",
      sourceInput: 'raw query',
      publishedDate: '2026-07-08T10:00:00Z',
    });
  });

  it('comment 映射作者、所属 story 与正文摘要', () => {
    const hit = parseHackerNewsHit({
      objectID: '201',
      author: 'simonw',
      story_title: 'Cloudflare acquires Deno',
      created_at: '2026-07-08T11:00:00Z',
      comment_text:
        '&gt; a full rewrite<p>Considering <a href="https:&#x2F;&#x2F;example.com&#x2F;x" rel="nofollow">this</a> was fast.',
    });

    expect(mapHackerNewsHit(hit ?? {}, 'comment', 'raw query')).toEqual({
      title: 'Comment by simonw on: Cloudflare acquires Deno',
      url: 'https://news.ycombinator.com/item?id=201',
      content: '> a full rewrite Considering this was fast. — 2026-07-08T11:00:00Z',
      sourceInput: 'raw query',
      publishedDate: '2026-07-08T11:00:00Z',
    });
  });

  it('缺少条目 ID 的命中不产生结果', () => {
    expect(mapHackerNewsHit({ title: 'No id' }, 'story', 'raw')).toBeUndefined();
  });
});

describe('Hacker News 搜索执行', () => {
  it('story 与 comment 分别请求，并把参数映射到 Algolia', async () => {
    const capture = makeFetch();
    const request = makeRequest(
      '"zig rewrite" -node site:news.ycombinator.com after:2026-10-01 before:2026-10-08',
      { count: 6 },
    );

    await searchHackerNews(request, { fetchImpl: capture.fetchImpl });

    const shared = {
      query: '"zig rewrite" -node',
      advancedSyntax: 'true',
      hitsPerPage: '6',
      numericFilters: `created_at_i>=${Date.parse('2026-10-01') / 1000},created_at_i<${Date.parse('2026-10-08') / 1000}`,
    };
    expect(capture.urls.map((url) => Object.fromEntries(url.searchParams))).toEqual([
      { ...shared, tags: 'story' },
      { ...shared, tags: 'comment' },
    ]);
  });

  it('合并 story 与 comment 并统一链接到 HN 条目页', async () => {
    const capture = makeFetch({
      story: [
        {
          objectID: '101',
          title: 'Rewriting Bun in Rust',
          url: 'https://bun.sh/blog/rust',
          author: 'jarred',
          points: 795,
          num_comments: 534,
          created_at: '2026-07-08T10:00:00Z',
        },
        { title: 'Hit without an id' },
      ],
      comment: [
        {
          objectID: '201',
          author: 'simonw',
          story_title: 'Cloudflare acquires Deno',
          comment_text: 'fast',
        },
      ],
    });

    const results = await searchHackerNews(makeRequest('bun rust rewrite site:news.ycombinator.com', { count: 4 }), {
      fetchImpl: capture.fetchImpl,
    });

    expect(results.map((item) => item.url)).toEqual([
      'https://news.ycombinator.com/item?id=101',
      'https://news.ycombinator.com/item?id=201',
    ]);
    expect(results[0]?.title).toBe('Rewriting Bun in Rust');
    expect(results[1]?.title).toBe('Comment by simonw on: Cloudflare acquires Deno');
  });

  it('空命中返回空列表', async () => {
    const capture = makeFetch();

    const results = await searchHackerNews(makeRequest('tern site:news.ycombinator.com'), {
      fetchImpl: capture.fetchImpl,
    });

    expect(results).toEqual([]);
  });

  it('仅含 site: 的查询只请求 story', async () => {
    const capture = makeFetch();

    await searchHackerNews(makeRequest('site:news.ycombinator.com'), { fetchImpl: capture.fetchImpl });

    expect(capture.urls).toHaveLength(1);
    expect(capture.urls[0]?.searchParams.get('tags')).toBe('story');
    expect(capture.urls[0]?.searchParams.get('query')).toBe('');
  });

  it('非 2xx 响应抛出可降级的源错误', async () => {
    const capture = makeFetch({}, 429);

    const failure = searchHackerNews(makeRequest('tern'), { fetchImpl: capture.fetchImpl });

    await expect(failure).rejects.toBeInstanceOf(ProviderSearchError);
    await expect(failure).rejects.toMatchObject({ providerId: 'hackernews', status: 429 });
  });
});
