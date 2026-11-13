/**
 * query 解析器测试 — 操作符解析、容错降级与方言回拼
 * @jest-environment node
 */
import { parseSearchQuery, primaryLang } from '../query';
import { formatQuery, GOOGLE_QUERY_SYNTAX, HTML_QUERY_SYNTAX } from '../format';

describe('parseSearchQuery 基础解析', () => {
  it('纯文本查询原样保留', () => {
    const parsed = parseSearchQuery('react 性能优化');
    expect(parsed.text).toBe('react 性能优化');
    expect(parsed.sites).toEqual([]);
    expect(parsed.hasDirectives).toBe(false);
  });

  it('解析 site: 到 sites 字段', () => {
    const parsed = parseSearchQuery('rust tutorial site:docs.rs');
    expect(parsed.sites).toEqual(['docs.rs']);
    expect(parsed.text).toBe('rust tutorial');
  });

  it('解析多个 site: 为多值 OR', () => {
    const parsed = parseSearchQuery('serde site:docs.rs site:github.com');
    expect(parsed.sites).toEqual(['docs.rs', 'github.com']);
  });

  it('解析 -site: 排除站点', () => {
    const parsed = parseSearchQuery('rust -site:reddit.com');
    expect(parsed.excludedSites).toEqual(['reddit.com']);
    expect(parsed.sites).toEqual([]);
  });

  it('site: 规范化去协议与通配', () => {
    const parsed = parseSearchQuery('site:https://*.Example.com/ rust');
    expect(parsed.sites).toEqual(['example.com']);
  });

  it('解析 after:/before: 日期（完整格式）', () => {
    const parsed = parseSearchQuery('release after:2024-03-01 before:2024-06-15');
    expect(parsed.after).toBe('2024-03-01');
    expect(parsed.before).toBe('2024-06-15');
    expect(parsed.text).toBe('release');
  });

  it('日期仅年/年月时补首日', () => {
    expect(parseSearchQuery('a after:2024').after).toBe('2024-01-01');
    expect(parseSearchQuery('a after:2024-03').after).toBe('2024-03-01');
  });

  it('解析 lang: 为小写', () => {
    expect(parseSearchQuery('新闻 lang:zh-CN').lang).toBe('zh-cn');
  });

  it('解析引号短语', () => {
    const parsed = parseSearchQuery('"exact phrase" word');
    expect(parsed.terms).toEqual([
      { text: 'exact phrase', phrase: true },
      { text: 'word' },
    ]);
  });

  it('解析 -词 否定', () => {
    const parsed = parseSearchQuery('apple -fruit');
    expect(parsed.terms).toEqual([{ text: 'apple' }, { text: 'fruit', negated: true }]);
  });

  it('裸 OR 相邻词条成组', () => {
    const parsed = parseSearchQuery('react OR vue guide');
    expect(parsed.terms).toEqual([
      { text: 'react', group: 1 },
      { text: 'vue', group: 1 },
      { text: 'guide' },
    ]);
  });

  it('domain: 作为 site: 别名', () => {
    expect(parseSearchQuery('x domain:example.org').sites).toEqual(['example.org']);
  });

  it('解析 inurl: 与 filetype: 路径型操作符', () => {
    const parsed = parseSearchQuery('raw pointer inurl:docs filetype:md');
    expect(parsed.inUrl).toEqual(['docs']);
    expect(parsed.fileTypes).toEqual(['md']);
    expect(parsed.text).toBe('raw pointer');
    expect(parsed.hasDirectives).toBe(true);
  });

  it('路径型操作符否定式保留', () => {
    const parsed = parseSearchQuery('api -inurl:legacy -filetype:pdf');
    expect(parsed.excludedInUrl).toEqual(['legacy']);
    expect(parsed.excludedFileTypes).toEqual(['pdf']);
  });
});

describe('parseSearchQuery 容错降级', () => {
  it('非法日期值降级为普通词', () => {
    const parsed = parseSearchQuery('release after:someday');
    expect(parsed.after).toBeUndefined();
    expect(parsed.terms).toEqual([{ text: 'release' }, { text: 'after:someday' }]);
  });

  it('空值操作符降级为普通词', () => {
    const parsed = parseSearchQuery('site: example');
    expect(parsed.sites).toEqual([]);
    expect(parsed.terms).toEqual([{ text: 'site:' }, { text: 'example' }]);
  });

  it('未知操作符保留为普通词', () => {
    const parsed = parseSearchQuery('ratio 16:9 TS2345:');
    expect(parsed.terms).toEqual([{ text: 'ratio' }, { text: '16:9' }, { text: 'TS2345:' }]);
  });

  it('URL 中的冒号不被误判为操作符', () => {
    const parsed = parseSearchQuery('https://example.com/a:b docs');
    expect(parsed.hasDirectives).toBe(false);
    expect(parsed.terms.some((t) => t.text === 'https://example.com/a:b')).toBe(true);
  });
});

describe('formatQuery 方言回拼', () => {
  it('零方言只回拼纯关键词（否定词丢弃）', () => {
    const parsed = parseSearchQuery('apple -fruit site:example.com');
    expect(formatQuery(parsed)).toBe('apple');
  });

  it('完整 Google 方言回拼全部操作符', () => {
    const parsed = parseSearchQuery('apple -fruit site:example.com after:2024-01-01');
    expect(formatQuery(parsed, GOOGLE_QUERY_SYNTAX)).toBe('apple -fruit site:example.com after:2024-01-01');
  });

  it('多 site + OR 方言回拼括号分组', () => {
    const parsed = parseSearchQuery('serde site:docs.rs site:github.com');
    expect(formatQuery(parsed, { site: true, or: true })).toBe('serde (site:docs.rs OR site:github.com)');
  });

  it('启用 negation 但禁用 phrases 时短语拆为普通词', () => {
    const parsed = parseSearchQuery('"exact phrase"');
    expect(formatQuery(parsed, { negation: true })).toBe('exact phrase');
  });

  it('仅含操作符且方言未启用时以约束值兜底', () => {
    const parsed = parseSearchQuery('site:example.com');
    expect(formatQuery(parsed)).toBe('example.com');
  });

  it('HTML 引擎降级：正向路径约束转为关键词，否定式保留', () => {
    const parsed = parseSearchQuery('serde site:docs.rs inurl:guide filetype:md -site:reddit.com');
    expect(formatQuery(parsed, HTML_QUERY_SYNTAX)).toBe('serde docs.rs -site:reddit.com guide md');
  });

  it('HTML 引擎降级：同时含关键词与操作符时不整页零结果', () => {
    const parsed = parseSearchQuery('react inurl:hooks');
    expect(formatQuery(parsed, HTML_QUERY_SYNTAX)).toContain('react');
    expect(formatQuery(parsed, HTML_QUERY_SYNTAX)).toContain('hooks');
  });
});

describe('primaryLang 主子标签提取', () => {
  it('取 - 前主子标签', () => {
    expect(primaryLang('zh-cn')).toBe('zh');
  });

  it('未定义返回 undefined', () => {
    expect(primaryLang(undefined)).toBeUndefined();
  });
});
