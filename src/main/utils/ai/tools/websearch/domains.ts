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

// 归一化域名列表（丢弃空值）
function normalizeDomains(values: readonly string[] | undefined): string[] {
  if (!values || values.length === 0) {
    return [];
  }
  const domains: string[] = [];
  for (const value of values) {
    const domain = normalizeDomain(value);
    if (domain) domains.push(domain);
  }
  return domains;
}

// 判断主机是否命中域名（相等或其子域）
function hostMatches(host: string, domain: string): boolean {
  return host === domain || host.endsWith(`.${domain}`);
}

// 判断 URL 是否命中排除域名（含子域）
export function isDomainExcluded(url: string, excludeDomains: readonly string[]): boolean {
  const excluded = normalizeDomains(excludeDomains);
  if (excluded.length === 0) {
    return false;
  }
  let host: string;
  try {
    host = new URL(url).hostname.toLowerCase();
  } catch {
    return false;
  }
  return excluded.some((domain) => hostMatches(host, domain));
}

// 结果范围（可选：结果范围过滤配置）
export interface ResultScope {
  // 限定站点（多值 OR，含子域）
  sites?: readonly string[];
  // 排除站点（含子域）
  excludedSites?: readonly string[];
  // 全局排除域名（含子域）
  excludeDomains?: readonly string[];
}

// 按站点范围统一过滤结果（源未原生支持的多站点/排除站点在此兜底）
export function filterScopedResults(results: SearchResultItem[], scope: ResultScope): SearchResultItem[] {
  const sites = normalizeDomains(scope.sites);
  const excluded = [...normalizeDomains(scope.excludedSites), ...normalizeDomains(scope.excludeDomains)];
  if (sites.length === 0 && excluded.length === 0) {
    return results;
  }
  return results.filter((item) => {
    let host: string;
    try {
      host = new URL(item.url).hostname.toLowerCase();
    } catch {
      // 无法解析的地址仅在无站点限定时保留
      return sites.length === 0;
    }
    if (sites.length > 0 && !sites.some((domain) => hostMatches(host, domain))) {
      return false;
    }
    return !excluded.some((domain) => hostMatches(host, domain));
  });
}

// 过滤命中排除域名的结果
export function filterExcludedDomains(
  results: SearchResultItem[],
  excludeDomains: readonly string[] | undefined,
): SearchResultItem[] {
  return filterScopedResults(results, { excludeDomains });
}
