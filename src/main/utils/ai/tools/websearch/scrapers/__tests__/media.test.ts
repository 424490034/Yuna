/**
 * @jest-environment node
 */
// info Open Library/Reddit/YouTube 抓取器测试

import { openLibraryScraper, parseOpenLibraryTarget } from '../openlibrary';
import { redditScraper } from '../reddit';
import { youtubeScraper, extractYouTubeVideoId } from '../youtube';
import { createRoutedFetch, errorResponse, jsonResponse } from './helpers';

// info Open Library works fixture
const olWork = JSON.stringify({
  title: 'Clean Code',
  first_publish_date: '2008',
  description: { value: 'A handbook of agile software craftsmanship.' },
  subjects: ['Software', 'Programming'],
});

// info Open Library ISBN books API fixture
const olBooks = JSON.stringify({
  'ISBN:9780132350884': {
    title: 'Clean Code',
    authors: [{ name: 'Robert C. Martin' }],
    publishers: [{ name: 'Prentice Hall' }],
    publish_date: '2008',
    notes: 'A handbook of agile software craftsmanship.',
  },
});

// info Reddit .json fixture(post + comments)
const redditJson = JSON.stringify([
  {
    data: {
      children: [
        {
          kind: 't3',
          data: {
            title: 'What is new in TypeScript 6?',
            selftext: 'Release notes discussion.',
            author: 'tsfan',
            score: 340,
            num_comments: 55,
            subreddit: 'typescript',
            url: 'https://example.com/ts6',
            is_self: true,
          },
        },
      ],
    },
  },
  {
    data: {
      children: [
        { kind: 't1', data: { body: 'Great summary!', author: 'dev1', score: 20 } },
        { kind: 'more', data: {} },
      ],
    },
  },
]);

// info YouTube oEmbed fixture
const oembedJson = JSON.stringify({
  title: 'TypeScript in 100 seconds',
  author_name: 'Fireship',
  author_url: 'https://www.youtube.com/@Fireship',
  thumbnail_url: 'https://i.ytimg.com/vi/xyz/hqdefault.jpg',
});

describe('openlibrary 抓取器', () => {
  it('命中 openlibrary.org works 页并解析', async () => {
    // info 注入静态路由
    const fetchImpl = createRoutedFetch({
      'https://openlibrary.org/works/OL2059532W.json': jsonResponse(olWork),
    });

    const result = await openLibraryScraper.scrape(
      'https://openlibrary.org/works/OL2059532W',
      { fetchImpl },
    );

    // info 断言关键字段
    expect(result.title).toBe('Clean Code');
    expect(result.content).toContain('agile software craftsmanship');
    expect(result.content).toContain('Software, Programming');
  });

  it('命中 ISBN 页并解析 books API', async () => {
    // info 注入静态路由
    const fetchImpl = createRoutedFetch({
      'https://openlibrary.org/api/books?bibkeys=ISBN:9780132350884&format=json&jscmd=data':
        jsonResponse(olBooks),
    });

    const result = await openLibraryScraper.scrape(
      'https://openlibrary.org/isbn/9780132350884',
      { fetchImpl },
    );

    expect(result.title).toBe('Clean Code');
    expect(result.content).toContain('Robert C. Martin');
    expect(result.content).toContain('Prentice Hall');
  });

  it('定位解析覆盖三种资源形态', () => {
    expect(parseOpenLibraryTarget('https://openlibrary.org/works/OL1W')).toEqual({
      kind: 'work',
      key: 'OL1W',
    });
    expect(parseOpenLibraryTarget('https://openlibrary.org/books/OL2M')).toEqual({
      kind: 'edition',
      key: 'OL2M',
    });
    expect(parseOpenLibraryTarget('https://openlibrary.org/isbn/9780132350884')).toEqual({
      kind: 'isbn',
      key: '9780132350884',
    });
    expect(parseOpenLibraryTarget('https://openlibrary.org/search?q=x')).toBeNull();
  });

  it('接口失败时抛出错误', async () => {
    // info 注入 500 响应
    const fetchImpl = createRoutedFetch({
      'https://openlibrary.org/works/OL404W.json': errorResponse(500),
    });

    await expect(
      openLibraryScraper.scrape('https://openlibrary.org/works/OL404W', { fetchImpl }),
    ).rejects.toThrow();
  });
});

describe('reddit 抓取器', () => {
  it('命中 reddit.com 并解析帖子与评论', async () => {
    // info 注入静态路由
    const fetchImpl = createRoutedFetch({
      'https://www.reddit.com/r/typescript/comments/abc123/what_is_new_in_typescript_6.json':
        jsonResponse(redditJson),
    });

    const result = await redditScraper.scrape(
      'https://www.reddit.com/r/typescript/comments/abc123/what_is_new_in_typescript_6/',
      { fetchImpl },
    );

    // info 断言帖子与评论渲染
    expect(result.title).toBe('What is new in TypeScript 6?');
    expect(result.content).toContain('r/typescript');
    expect(result.content).toContain('Release notes discussion.');
    expect(result.content).toContain('Great summary!');
  });

  it('接口失败时抛出错误', async () => {
    // info 注入 403 响应
    const fetchImpl = createRoutedFetch({
      'https://www.reddit.com/r/x/comments/1/y.json': errorResponse(403),
    });

    await expect(
      redditScraper.scrape('https://www.reddit.com/r/x/comments/1/y', { fetchImpl }),
    ).rejects.toThrow();
  });
});

describe('youtube 抓取器', () => {
  it('命中 youtube.com watch 页并解析 oEmbed', async () => {
    // info 注入静态路由
    const fetchImpl = createRoutedFetch({
      'https://www.youtube.com/oembed?url=https%3A%2F%2Fwww.youtube.com%2Fwatch%3Fv%3Dabc-def-123&format=json':
        jsonResponse(oembedJson),
    });

    const result = await youtubeScraper.scrape(
      'https://www.youtube.com/watch?v=abc-def-123',
      { fetchImpl },
    );

    // info 断言关键字段
    expect(result.title).toBe('TypeScript in 100 seconds');
    expect(result.content).toContain('Fireship');
    expect(result.content).toContain('abc-def-123');
  });

  it('主 oEmbed 失败时降级 noembed', async () => {
    // info 源码统一用 watch 形态构造 oEmbed 地址,主接口 404 后降级 noembed
    const watchEncoded = encodeURIComponent('https://www.youtube.com/watch?v=abc-def-123');
    const fetchImpl = createRoutedFetch({
      [`https://www.youtube.com/oembed?url=${watchEncoded}&format=json`]: errorResponse(404),
      [`https://noembed.com/embed?url=${watchEncoded}`]: jsonResponse(oembedJson),
    });

    const result = await youtubeScraper.scrape('https://youtu.be/abc-def-123', { fetchImpl });

    expect(result.title).toBe('TypeScript in 100 seconds');
  });

  it('视频 ID 提取覆盖多形态并拒绝非法值', () => {
    expect(extractYouTubeVideoId('https://www.youtube.com/watch?v=abc-def-123')).toBe('abc-def-123');
    expect(extractYouTubeVideoId('https://youtu.be/abc-def-123')).toBe('abc-def-123');
    expect(extractYouTubeVideoId('https://www.youtube.com/shorts/abc-def-123')).toBe('abc-def-123');
    expect(extractYouTubeVideoId('https://www.youtube.com/watch?v=short')).toBeNull();
  });
});
