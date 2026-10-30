/**
 * @jest-environment node
 */
// info MDN/Stack Overflow 抓取器测试:URL 匹配 + 结构化解析

import { mdnScraper } from '../mdn';
import { stackOverflowScraper, parseStackExchangeTarget } from '../stackoverflow';
import { createRoutedFetch, errorResponse, jsonResponse } from './helpers';

// info MDN index.json fixture
const mdnJson = JSON.stringify({
  doc: {
    title: 'Array.prototype.map()',
    summary: 'The <code>map()</code> method creates a new array.',
    body: [
      { type: 'prose', value: { title: 'Try it', isH3: true, content: '<p>Basic usage.</p>' } },
      {
        type: 'prose',
        value: { content: '<p><code>map()</code> calls a function once per element.</p>' },
      },
      { type: 'code_example', value: { title: 'Syntax', language: 'js', code: 'arr.map(fn)' } },
      { type: 'browser_compatibility', value: { title: 'Browser compat' } },
    ],
  },
});

// info SE 问题 fixture
const soQuestion = JSON.stringify({
  items: [
    {
      title: 'How to use useEffect in React?',
      body: '<p>I want to run side effects.</p>',
      score: 42,
      answer_count: 2,
      is_answered: true,
      tags: ['reactjs', 'hooks'],
      owner: { display_name: 'alice' },
    },
  ],
});

// info SE 回答 fixture
const soAnswers = JSON.stringify({
  items: [
    {
      body: '<p>Use the dependency array.</p>',
      score: 30,
      is_accepted: true,
      owner: { display_name: 'bob' },
    },
  ],
});

describe('mdn 抓取器', () => {
  it('命中 developer.mozilla.org 并解析 index.json', async () => {
    // info 注入静态路由
    const fetchImpl = createRoutedFetch({
      'https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Array/map/index.json':
        jsonResponse(mdnJson),
    });

    const url =
      'https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Array/map';
    const result = await mdnScraper.scrape(url, { fetchImpl });

    // info 断言标题与各 section 渲染
    expect(result.title).toBe('Array.prototype.map()');
    expect(result.content).toContain('creates a new array');
    expect(result.content).toContain('### Try it');
    expect(result.content).toContain('```js');
    expect(result.content).toContain('Browser compat');
  });

  it('非 docs 路径拒绝', async () => {
    await expect(
      mdnScraper.scrape('https://developer.mozilla.org/en-US/search', {
        fetchImpl: createRoutedFetch({}),
      }),
    ).rejects.toThrow('MDN');
  });

  it('接口失败时抛出错误', async () => {
    // info 注入 500 响应
    const fetchImpl = createRoutedFetch({
      'https://developer.mozilla.org/en-US/docs/Web/x/index.json': errorResponse(500),
    });

    await expect(
      mdnScraper.scrape('https://developer.mozilla.org/en-US/docs/Web/x', { fetchImpl }),
    ).rejects.toThrow();
  });
});

describe('stackoverflow 抓取器', () => {
  it('命中 stackoverflow.com 并解析问题与回答', async () => {
    // info 注入静态路由
    const fetchImpl = createRoutedFetch({
      'https://api.stackexchange.com/2.3/questions/12345?order=desc&sort=votes&site=stackoverflow&filter=withbody':
        jsonResponse(soQuestion),
      'https://api.stackexchange.com/2.3/questions/12345/answers?order=desc&sort=votes&site=stackoverflow&filter=withbody':
        jsonResponse(soAnswers),
    });

    const result = await stackOverflowScraper.scrape(
      'https://stackoverflow.com/questions/12345/how-to-use-useeffect',
      { fetchImpl },
    );

    // info 断言问题与回答渲染
    expect(result.title).toBe('How to use useEffect in React?');
    expect(result.content).toContain('42');
    expect(result.content).toContain('Use the dependency array.');
    expect(result.content).toContain('(已采纳)');
  });

  it('站点参数解析覆盖独立站与子域', () => {
    expect(parseStackExchangeTarget('https://askubuntu.com/questions/99/x')?.site).toBe('askubuntu');
    expect(parseStackExchangeTarget('https://unix.stackexchange.com/questions/1/y')?.site).toBe('unix');
    expect(parseStackExchangeTarget('https://example.com/questions/1/z')).toBeNull();
  });

  it('API 失败时抛出错误', async () => {
    // info 注入 500 响应
    const fetchImpl = createRoutedFetch({
      'https://api.stackexchange.com/2.3/questions/1?order=desc&sort=votes&site=stackoverflow&filter=withbody':
        errorResponse(500),
    });

    await expect(
      stackOverflowScraper.scrape('https://stackoverflow.com/questions/1/q', { fetchImpl }),
    ).rejects.toThrow();
  });
});
