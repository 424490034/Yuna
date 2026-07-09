import type { WebSearchResult } from '../../../_shared/webSearchTypes';

/**
 * 检查 URL 是否匹配域名黑名单
 * @param url - 需要检查的 URL
 * @param excludeDomains - 排除域名列表
 * @returns 是否应该被过滤
 */
export function isUrlBlacklisted(url: string, excludeDomains: string[]): boolean {
  if (excludeDomains.length === 0) {
    return false;
  }

  const urlLower = url.toLowerCase();

  for (const pattern of excludeDomains) {
    // 正则表达式模式（以 / 开头和结尾）
    if (pattern.startsWith('/') && pattern.endsWith('/')) {
      try {
        const regex = new RegExp(pattern.slice(1, -1), 'i');
        if (regex.test(urlLower)) {
          return true;
        }
      } catch {
        // 无效正则，跳过
      }
      continue;
    }

    // Match Pattern 风格：*://*.example.com/*
    // 简化为包含匹配
    const normalizedPattern = pattern
      .replace(/\*:\/\//g, '')
      .replace(/\/\*/g, '')
      .replace(/\*/g, '')
      .toLowerCase();

    if (normalizedPattern && urlLower.includes(normalizedPattern)) {
      return true;
    }
  }

  return false;
}

/**
 * 过滤搜索结果中的黑名单域名
 * @param results - 搜索结果列表
 * @param excludeDomains - 排除域名列表
 * @returns 过滤后的结果
 */
export function filterResultsByBlacklist(results: WebSearchResult[], excludeDomains: string[]): WebSearchResult[] {
  if (excludeDomains.length === 0) {
    return results;
  }
  return results.filter((r) => !isUrlBlacklisted(r.url, excludeDomains));
}