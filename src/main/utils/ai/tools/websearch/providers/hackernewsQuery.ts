/**
 * Hacker News 查询判定与查询参数构造（纯函数）
 * 用于识别 HN 限定查询，并把结构化查询映射为 Algolia HN Search 参数
 */
import type { QuerySyntax, StructuredQuery } from '../query';
import { renderTerms } from '../format';

// Hacker News 搜索源标识
export const HACKER_NEWS_PROVIDER_ID = 'hackernews';

// Hacker News 站点主机名
export const HACKER_NEWS_HOST = 'news.ycombinator.com';

// Algolia 查询语法（支持引号短语与 -否定，不支持 OR 分组）
const HN_QUERY_SYNTAX: QuerySyntax = { phrases: true, negation: true };

// 判断单个 site: 值是否指向 Hacker News（允许携带路径）
export function isHackerNewsSite(site: string): boolean {
  const host = site
    .trim()
    .toLowerCase()
    .replace(/^[a-z][a-z0-9+.-]*:\/\//, '')
    .replace(/^www\./, '')
    .split('/')[0]
    .replace(/\.$/, '');
  return host === HACKER_NEWS_HOST;
}

// 判断查询是否被完全限定到 Hacker News（至少一个 site: 且全部命中）
export function isHackerNewsScopedSites(sites: readonly string[]): boolean {
  return sites.length > 0 && sites.every(isHackerNewsSite);
}

// 构造 Algolia 关键词查询（不含 site: 与日期约束，仅短语/否定/自由词）
export function buildHackerNewsKeywordQuery(parsed: StructuredQuery): string {
  return renderTerms(parsed.terms, HN_QUERY_SYNTAX).trim();
}

// 构造 created_at_i 时间范围过滤（after 含当日，before 不含当日）
export function buildHackerNewsNumericFilters(parsed: StructuredQuery): string[] {
  const filters: string[] = [];
  if (parsed.after) {
    filters.push(`created_at_i>=${Date.parse(parsed.after) / 1000}`);
  }
  if (parsed.before) {
    filters.push(`created_at_i<${Date.parse(parsed.before) / 1000}`);
  }
  return filters;
}
