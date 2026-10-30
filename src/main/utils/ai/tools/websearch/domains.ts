/**
 * 结果域名过滤
 * 支持排除指定域名及其全部子域（大小写不敏感）
 */
import type { SearchResultItem } from './providers/types';

// 归一化排除域名（去协议/路径/端口/前后点，转小写）
function normalizeDomain(value: string): string {
  let domain = value.trim().toLowerCase();
  if (!domain) {
    return '';
  }
  domain = domain.replace(/^[a-z]+:\/\//, '');
  domain = domain.split('/')[0] ?? '';
  domain = domain.split(':')[0] ?? '';
  return domain.replace(/^\.+|\.+$/g, '');
}

// 判断 URL 是否命中排除域名（含子域）
export function isDomainExcluded(url: string, excludeDomains: readonly string[]): boolean {
  if (excludeDomains.length === 0) {
    return false;
  }
  let host: string;
  try {
    host = new URL(url).hostname.toLowerCase();
  } catch {
    return false;
  }
  return excludeDomains.some((domain) => {
    const normalized = normalizeDomain(domain);
    if (!normalized) {
      return false;
    }
    return host === normalized || host.endsWith(`.${normalized}`);
  });
}

// 过滤命中排除域名的结果
export function filterExcludedDomains(
  results: SearchResultItem[],
  excludeDomains: readonly string[] | undefined,
): SearchResultItem[] {
  if (!excludeDomains || excludeDomains.length === 0) {
    return results;
  }
  return results.filter((item) => !isDomainExcluded(item.url, excludeDomains));
}
