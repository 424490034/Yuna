/**
 * 站点特化 reader 编排：按域名选择规则，规则可整体关闭或按 ID 禁用
 */
import { SITE_READER_RULES } from './siteReadersRules';
import type {
  SiteReaderId,
  SiteReaderInput,
  SiteReaderResult,
} from './siteReadersRules';

export { SITE_READER_IDS } from './siteReadersRules';
export type {
  SiteReaderId,
  SiteReaderMetadata,
  SiteReaderResult,
} from './siteReadersRules';

// 站点规则查询条件
export interface SiteReaderQuery {
  enabled?: boolean;
  disabledIds?: readonly string[];
}

// 在规则表中选择首个未禁用的匹配规则
function selectRule(url: URL, query: SiteReaderQuery) {
  const disabled = new Set(query.disabledIds ?? []);
  return SITE_READER_RULES.find(
    (rule) => !disabled.has(rule.id) && rule.matches(url),
  );
}

// 列出所有规则 ID
export function listSiteReaderIds(): SiteReaderId[] {
  return SITE_READER_RULES.map((rule) => rule.id);
}

// 按 URL 解析命中的规则
export function resolveSiteReader(
  rawUrl: string,
  query: SiteReaderQuery = {},
): { id: SiteReaderId } | undefined {
  if (query.enabled === false) {
    return undefined;
  }
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    return undefined;
  }
  const rule = selectRule(url, query);
  return rule ? { id: rule.id } : undefined;
}

// 应用站点规则提取内容，失败时返回空以便回退原链路
export function applySiteReader(
  params: { url: string; html: string } & SiteReaderQuery,
): SiteReaderResult | null {
  if (params.enabled === false) {
    return null;
  }
  let url: URL;
  try {
    url = new URL(params.url);
  } catch {
    return null;
  }
  const rule = selectRule(url, params);
  if (!rule) {
    return null;
  }
  const input: SiteReaderInput = { html: params.html, url };
  try {
    return rule.extract(input);
  } catch {
    return null;
  }
}
