/**
 * 检索约束过滤测试 — 查询解析、结果层宽松过滤与 HTML 引擎查询降级（无真实网络）
 * @jest-environment node
 */
import { parseSearchQuery } from '../query';
import {
  applyQueryConstraints,
  applyResultConstraintsBySource,
  formatScraperQuery,
  matchesFiletype,
  matchesSite,
} from '../searchConstraintsCore';
import type { SearchResultItem } from '../providers/types';

// 构造搜索结果
function makeResult(url: string, content = '', publishedDate?: string): SearchResultItem {
  return { title: url, url, content, sourceInput: 'test', ...(publishedDate ? { publishedDate } : {}) };
}

describe('parseSearchQuery filetype 解析', () => {
  it('解析 filetype: 与 -filetype:', () => {
    const parsed = parseSearchQuery('rust book filetype:pdf -filetype:html');
    expect(parsed.filetypes).toEqual(['pdf']);
    expect(parsed.excludedFiletypes).toEqual(['html']);
    expect(parsed.text).toBe('rust book');
  });

  it('ext: 作为 filetype: 别名并去前导点', () => {
    expect(parseSearchQuery('spec ext:.md').filetypes).toEqual(['md']);
  });

  it('非法文件类型降级为普通词', () => {
    const parsed = parseSearchQuery('a filetype:doc*');
    expect(parsed.filetypes).toEqual([]);
    expect(parsed.terms.some((term) => term.text === 'filetype:doc*')).toBe(true);
  });
});

describe('site/filetype 匹配', () => {
  it('站点匹配精确主机与子域，带路径时要求路径前缀', () => {
    expect(matchesSite('https://docs.rs/serde', 'docs.rs')).toBe(true);
    expect(matchesSite('https://sub.docs.rs/a', 'docs.rs')).toBe(true);
    expect(matchesSite('https://github.com/anthropics/sdk', 'github.com/anthropics')).toBe(true);
    expect(matchesSite('https://github.com/other/sdk', 'github.com/anthropics')).toBe(false);
  });

  it('文件类型匹配路径扩展名', () => {
    expect(matchesFiletype('https://example.com/a/book.pdf', 'pdf')).toBe(true);
    expect(matchesFiletype('https://example.com/a/book.PDF', '.pdf')).toBe(true);
    expect(matchesFiletype('https://example.com/a/book.html', 'pdf')).toBe(false);
  });
});

describe('applyQueryConstraints 宽松过滤', () => {
  it('逐维度过滤 site 与 filetype', () => {
    const query = parseSearchQuery('book site:example.com filetype:pdf');
    const filtered = applyQueryConstraints(
      [
        makeResult('https://example.com/a.pdf'),
        makeResult('https://example.com/a.html'),
        makeResult('https://other.com/a.pdf'),
      ],
      query,
    );
    expect(filtered.results.map((item) => item.url)).toEqual(['https://example.com/a.pdf']);
    expect(filtered.dropped).toEqual([]);
  });

  it('会清空全部结果的维度被跳过并记录', () => {
    const query = parseSearchQuery('book site:example.com filetype:pdf');
    const filtered = applyQueryConstraints([makeResult('https://other.com/a.html')], query);
    expect(filtered.results.map((item) => item.url)).toEqual(['https://other.com/a.html']);
    expect(filtered.dropped).toEqual(['site:example.com', 'filetype:pdf']);
  });

  it('日期维度按发布时间过滤，缺日期放行', () => {
    const query = parseSearchQuery('news after:2024-01-01 before:2024-02-01');
    const filtered = applyQueryConstraints(
      [
        makeResult('https://example.com/old', '', '2023-12-01'),
        makeResult('https://example.com/new', '', '2024-03-01'),
        makeResult('https://example.com/inside', '', '2024-01-15'),
        makeResult('https://example.com/unknown'),
      ],
      query,
    );
    expect(filtered.results.map((item) => item.url)).toEqual([
      'https://example.com/inside',
      'https://example.com/unknown',
    ]);
  });
});

describe('applyResultConstraintsBySource 多关键词约束', () => {
  it('按 sourceInput 应用各自约束并保持原始顺序', () => {
    const results: SearchResultItem[] = [
      { title: 'a', url: 'https://example.com/a.pdf', content: '', sourceInput: 'book filetype:pdf' },
      { title: 'b', url: 'https://other.com/b', content: '', sourceInput: 'news site:other.com' },
      { title: 'c', url: 'https://example.com/c.html', content: '', sourceInput: 'book filetype:pdf' },
    ];
    const filtered = applyResultConstraintsBySource({
      results,
      queriesBySource: new Map([
        ['book filetype:pdf', parseSearchQuery('book filetype:pdf')],
        ['news site:other.com', parseSearchQuery('news site:other.com')],
      ]),
    });
    expect(filtered.results.map((item) => item.title)).toEqual(['a', 'b']);
    expect(filtered.dropped).toEqual([]);
  });
});

describe('formatScraperQuery HTML 引擎查询降级', () => {
  it('路径型 site 降为普通关键词', () => {
    const query = 'sdk site:github.com/anthropics';
    expect(formatScraperQuery(query, parseSearchQuery(query))).toContain('github.com/anthropics');
    expect(formatScraperQuery(query, parseSearchQuery(query))).not.toContain('site:github.com/anthropics');
  });

  it('裸域 site 与否定式保留', () => {
    const query = 'rust site:docs.rs -site:reddit.com';
    expect(formatScraperQuery(query, parseSearchQuery(query))).toBe('rust site:docs.rs -site:reddit.com');
  });

  it('无操作符查询原样返回', () => {
    expect(formatScraperQuery('plain query', parseSearchQuery('plain query'))).toBe('plain query');
  });
});
