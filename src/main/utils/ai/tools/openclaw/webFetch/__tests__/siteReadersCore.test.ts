/**
 * 站点 reader 规则匹配与提取测试，全部使用本地 HTML 样例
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

describe('resolveSiteReader', () => {
  it('识别 Reddit 站点', () => {
    const rule = resolveSiteReader('https://www.reddit.com/r/test/comments/1');
    expect(rule?.id).toBe('reddit');
  });

  it('识别 readthedocs 站点', () => {
    const rule = resolveSiteReader('https://docs.example.readthedocs.io/en/latest/api.html');
    expect(rule?.id).toBe('readthedocs');
  });

  it('识别 SEC EDGAR 归档文档', () => {
    const rule = resolveSiteReader(
      'https://www.sec.gov/Archives/edgar/data/1234567/000123456726000001/doc.htm',
    );
    expect(rule?.id).toBe('sec-edgar');
  });

  it('普通站点不命中规则', () => {
    expect(resolveSiteReader('https://example.com/article')).toBeUndefined();
  });

  it('关闭或禁用后不命中', () => {
    expect(
      resolveSiteReader('https://www.reddit.com/r/test', { enabled: false }),
    ).toBeUndefined();
    expect(
      resolveSiteReader('https://www.reddit.com/r/test', {
        disabledIds: ['reddit'],
      }),
    ).toBeUndefined();
  });

  it('暴露可枚举的规则 ID', () => {
    expect(listSiteReaderIds()).toEqual([
      'reddit',
      'readthedocs',
      'sec-edgar',
      'github',
      'arxiv',
      'hacker-news',
      'wikipedia',
      'npm',
      'pypi',
      'mdn',
      'stack-overflow',
      'youtube',
    ]);
  });
});

describe('applySiteReader', () => {
  it('提取 Reddit 帖子正文', () => {
    const result = applySiteReader({
      url: 'https://www.reddit.com/r/test/comments/1',
      html: page(
        'A reddit post',
        '<div data-test-id="post-content"><p>Post body text</p></div>',
      ),
    });
    expect(result?.ruleId).toBe('reddit');
    expect(result?.text).toContain('Post body text');
    expect(result?.title).toBe('A reddit post');
  });

  it('提取 readthedocs 主内容', () => {
    const result = applySiteReader({
      url: 'https://docs.example.readthedocs.io/en/latest/api.html',
      html: page(
        'API docs',
        '<nav>menu</nav><div role="main"><h1>API</h1><p>Docs body</p></div>',
      ),
    });
    expect(result?.ruleId).toBe('readthedocs');
    expect(result?.text).toContain('Docs body');
    expect(result?.text).not.toContain('menu');
  });

  it('提取 SEC 归档文档正文', () => {
    const result = applySiteReader({
      url: 'https://www.sec.gov/Archives/edgar/data/1234567/000123456726000001/doc.htm',
      html: page('Form 10-K', '<div class="formContent"><p>Filing body</p></div>'),
    });
    expect(result?.ruleId).toBe('sec-edgar');
    expect(result?.text).toContain('Filing body');
  });

  it('SEC 公司目录页不走特化提取', () => {
    const result = applySiteReader({
      url: 'https://www.sec.gov/cgi-bin/browse-edgar?action=getcompany',
      html: page('Company', '<div class="formContent"><p>Profile</p></div>'),
    });
    expect(result).toBeNull();
  });

  it('页面缺少目标容器时返回空以便回退', () => {
    const result = applySiteReader({
      url: 'https://www.reddit.com/r/test/comments/1',
      html: page('A reddit post', '<div>No post container</div>'),
    });
    expect(result).toBeNull();
  });
});
