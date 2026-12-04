/**
 * 高价值站点 reader 规则测试：URL 匹配、规则选择、正文抽取与失败回退
 */
import {
  applySiteReader,
  listSiteReaderIds,
  resolveSiteReader,
} from '../siteReadersCore';

// 构造带标题的页面
function page(title: string, body: string): string {
  return `<html><head><title>${title}</title></head><body>${body}</body></html>`;
}

// 新增站点 URL 与期望规则
const matchCases: Array<{ url: string; id: string }> = [
  { url: 'https://github.com/owner/repo', id: 'github' },
  { url: 'https://gist.github.com/owner/abc', id: 'github' },
  { url: 'https://arxiv.org/abs/2401.00001', id: 'arxiv' },
  { url: 'https://news.ycombinator.com/item?id=1', id: 'hacker-news' },
  { url: 'https://en.wikipedia.org/wiki/Test', id: 'wikipedia' },
  { url: 'https://www.npmjs.com/package/foo', id: 'npm' },
  { url: 'https://pypi.org/project/foo/', id: 'pypi' },
  { url: 'https://developer.mozilla.org/en-US/docs/Web/API', id: 'mdn' },
  { url: 'https://stackoverflow.com/questions/1', id: 'stack-overflow' },
  { url: 'https://www.youtube.com/watch?v=abc', id: 'youtube' },
  { url: 'https://youtu.be/abc', id: 'youtube' },
];

describe('新增站点 URL 匹配', () => {
  it.each(matchCases)('$url 命中 $id', ({ url, id }) => {
    expect(resolveSiteReader(url)?.id).toBe(id);
  });

  it('非目标站点不误命中', () => {
    expect(resolveSiteReader('https://example.com/post')).toBeUndefined();
    expect(resolveSiteReader('https://notgithub.com/owner/repo')).toBeUndefined();
  });

  it('禁用指定规则后不命中', () => {
    expect(
      resolveSiteReader('https://github.com/owner/repo', {
        disabledIds: ['github'],
      }),
    ).toBeUndefined();
    expect(
      resolveSiteReader('https://pypi.org/project/foo/', { enabled: false }),
    ).toBeUndefined();
  });

  it('规则 ID 列表包含新增站点', () => {
    expect(listSiteReaderIds()).toEqual(
      expect.arrayContaining([
        'github',
        'arxiv',
        'hacker-news',
        'wikipedia',
        'npm',
        'pypi',
        'mdn',
        'stack-overflow',
        'youtube',
      ]),
    );
  });
});

// 新增站点抽取夹具与期望正文
const extractCases: Array<{
  name: string;
  url: string;
  title: string;
  body: string;
  expected: string;
}> = [
  {
    name: 'GitHub README',
    url: 'https://github.com/owner/repo',
    title: 'GitHub repo',
    body: '<nav>Repo nav</nav><article class="markdown-body"><h1>Title</h1><p>Hello github</p></article>',
    expected: 'Hello github',
  },
  {
    name: 'arXiv 摘要',
    url: 'https://arxiv.org/abs/2401.00001',
    title: 'Paper',
    body: '<blockquote class="abstract"><p>Abstract body</p></blockquote>',
    expected: 'Abstract body',
  },
  {
    name: 'Hacker News 评论树',
    url: 'https://news.ycombinator.com/item?id=1',
    title: 'HN item',
    body: '<table class="comment-tree"><tr><td class="default">Comment body</td></tr></table>',
    expected: 'Comment body',
  },
  {
    name: 'Wikipedia 正文',
    url: 'https://en.wikipedia.org/wiki/Test',
    title: 'Wiki page',
    body: '<div id="mw-content-text"><div class="mw-parser-output"><p>Wiki body</p></div></div><nav>Site menu</nav>',
    expected: 'Wiki body',
  },
  {
    name: 'npm 说明',
    url: 'https://www.npmjs.com/package/foo',
    title: 'npm package',
    body: '<div id="readme" class="markdown-body"><p>Package readme</p></div>',
    expected: 'Package readme',
  },
  {
    name: 'PyPI 项目说明',
    url: 'https://pypi.org/project/foo/',
    title: 'PyPI project',
    body: '<div id="description"><p>Project description</p></div>',
    expected: 'Project description',
  },
  {
    name: 'MDN 文档',
    url: 'https://developer.mozilla.org/en-US/docs/Web/API',
    title: 'MDN page',
    body: '<main id="content"><article class="main-page-content"><p>MDN content</p></article></main>',
    expected: 'MDN content',
  },
  {
    name: 'StackOverflow 问题',
    url: 'https://stackoverflow.com/questions/1',
    title: 'SO question',
    body: '<div class="s-prose js-post-body"><p>Question body</p></div>',
    expected: 'Question body',
  },
  {
    name: 'YouTube 描述',
    url: 'https://www.youtube.com/watch?v=abc',
    title: 'Video',
    body: '<div id="description"><p>Video description</p></div>',
    expected: 'Video description',
  },
];

describe('新增站点正文抽取', () => {
  it.each(extractCases)('$name', ({ url, title, body, expected }) => {
    const result = applySiteReader({ url, html: page(title, body) });
    expect(result).not.toBeNull();
    expect(result?.text).toContain(expected);
    expect(result?.title).toBe(title);
    expect(result?.metadata?.site).toBe(new URL(url).hostname);
  });
});

describe('新增站点失败回退', () => {
  it('目标站点缺少正文容器时返回空以便回退', () => {
    expect(
      applySiteReader({
        url: 'https://github.com/owner/repo',
        html: page('GitHub repo', '<div>no readme</div>'),
      }),
    ).toBeNull();
    expect(
      applySiteReader({
        url: 'https://en.wikipedia.org/wiki/Test',
        html: page('Wiki page', '<div>no content</div>'),
      }),
    ).toBeNull();
  });

  it('非目标站点即使存在同类容器也不提取', () => {
    expect(
      applySiteReader({
        url: 'https://example.com/post',
        html: page('Example', '<article class="markdown-body"><p>body</p></article>'),
      }),
    ).toBeNull();
  });

  it('规则禁用或整体关闭时返回空', () => {
    expect(
      applySiteReader({
        url: 'https://pypi.org/project/foo/',
        html: page('PyPI project', '<div id="description"><p>desc</p></div>'),
        disabledIds: ['pypi'],
      }),
    ).toBeNull();
    expect(
      applySiteReader({
        url: 'https://pypi.org/project/foo/',
        html: page('PyPI project', '<div id="description"><p>desc</p></div>'),
        enabled: false,
      }),
    ).toBeNull();
  });

  it('非法 URL 不命中也不抛出', () => {
    expect(resolveSiteReader('not a url')).toBeUndefined();
    expect(applySiteReader({ url: 'not a url', html: page('t', '<p>x</p>') })).toBeNull();
  });
});
