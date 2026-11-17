/**
 * 检索约束结果层过滤
 * site/filetype/日期约束在结果返回后宽松兜底，避免误配导致整页零结果
 */
import type { StructuredQuery } from './query';
import { formatQuery, GOOGLE_QUERY_SYNTAX } from './format';
import type { SearchResultItem } from './providers/types';

// 免费 HTML 引擎 ID（查询需降级路径型操作符）
export const SCRAPER_ENGINE_IDS: ReadonlySet<string> = new Set([
  'duckduckgo',
  'bing',
  'startpage',
  'mojeek',
  'ecosia',
]);

// 约束过滤结果
export interface ConstraintsFilterResult<T> {
  // 保留下来的结果
  results: T[];
  // 因会清空全部结果而被跳过的约束维度
  dropped: string[];
}

// 约束维度定义
interface ConstraintDimension {
  // 维度标签（用于记录被跳过的约束）
  label: string;
  // 单条结果判定
  predicate: (result: SearchResultItem) => boolean;
}

// 解析 URL 主机与路径（非法 URL 返回 undefined）
function hostAndPath(rawUrl: string): { host: string; path: string } | undefined {
  try {
    const url = new URL(rawUrl);
    return { host: url.hostname.toLowerCase(), path: url.pathname };
  } catch {
    return undefined;
  }
}

// 判断站点约束（主机精确或子域；站点带路径时要求路径前缀）
export function matchesSite(rawUrl: string, site: string): boolean {
  const parsed = hostAndPath(rawUrl);
  if (!parsed) return false;
  const slash = site.indexOf('/');
  const siteHost = (slash === -1 ? site : site.slice(0, slash)).toLowerCase();
  const sitePath = slash === -1 ? '' : site.slice(slash);
  if (!siteHost) return false;
  if (parsed.host !== siteHost && !parsed.host.endsWith(`.${siteHost}`)) return false;
  if (sitePath && !parsed.path.toLowerCase().startsWith(sitePath.toLowerCase())) return false;
  return true;
}

// 判断文件类型约束（URL 路径以 .扩展名 结尾）
export function matchesFiletype(rawUrl: string, extension: string): boolean {
  const parsed = hostAndPath(rawUrl);
  if (!parsed) return false;
  const ext = extension.replace(/^\./, '').toLowerCase();
  if (!ext) return false;
  return parsed.path.toLowerCase().endsWith(`.${ext}`);
}

// 解析结果发布时间（优先 publishedDate，其次正文中的 ISO 日期）
function resolveResultTime(result: SearchResultItem): number | undefined {
  const candidates = [result.publishedDate, result.content];
  for (const candidate of candidates) {
    if (!candidate) continue;
    const direct = Date.parse(candidate);
    if (!Number.isNaN(direct)) return direct;
    const iso = /\b(\d{4}-\d{2}-\d{2})\b/.exec(candidate);
    if (iso?.[1]) {
      const parsed = Date.parse(iso[1]);
      if (!Number.isNaN(parsed)) return parsed;
    }
  }
  return undefined;
}

// 构造结构化查询对应的约束维度（空约束不产生维度）
function constraintDimensions(query: StructuredQuery): ConstraintDimension[] {
  const dimensions: ConstraintDimension[] = [];
  const sites = query.sites ?? [];
  const excludedSites = query.excludedSites ?? [];
  const filetypes = query.filetypes ?? [];
  const excludedFiletypes = query.excludedFiletypes ?? [];
  if (sites.length > 0) {
    dimensions.push({
      label: sites.map((site) => `site:${site}`).join(' OR '),
      predicate: (result) => sites.some((site) => matchesSite(result.url, site)),
    });
  }
  if (excludedSites.length > 0) {
    dimensions.push({
      label: excludedSites.map((site) => `-site:${site}`).join(' '),
      predicate: (result) => !excludedSites.some((site) => matchesSite(result.url, site)),
    });
  }
  if (filetypes.length > 0) {
    dimensions.push({
      label: filetypes.map((ext) => `filetype:${ext}`).join(' OR '),
      predicate: (result) => filetypes.some((ext) => matchesFiletype(result.url, ext)),
    });
  }
  if (excludedFiletypes.length > 0) {
    dimensions.push({
      label: excludedFiletypes.map((ext) => `-filetype:${ext}`).join(' '),
      predicate: (result) => !excludedFiletypes.some((ext) => matchesFiletype(result.url, ext)),
    });
  }
  if (query.after !== undefined || query.before !== undefined) {
    const afterMs = query.after ? Date.parse(query.after) : undefined;
    const beforeMs = query.before ? Date.parse(query.before) : undefined;
    dimensions.push({
      label: [query.after ? `after:${query.after}` : '', query.before ? `before:${query.before}` : '']
        .filter(Boolean)
        .join(' '),
      predicate: (result) => {
        const time = resolveResultTime(result);
        // 无日期结果无法证明违规，放行
        if (time === undefined) return true;
        if (afterMs !== undefined && time < afterMs) return false;
        if (beforeMs !== undefined && time >= beforeMs) return false;
        return true;
      },
    });
  }
  return dimensions;
}

// 单条结果是否满足全部约束
export function matchesQueryConstraints(result: SearchResultItem, query: StructuredQuery): boolean {
  return constraintDimensions(query).every((dimension) => dimension.predicate(result));
}

// 宽松过滤：逐维度应用，会清空全部结果的维度跳过并记录
export function applyQueryConstraints(
  results: readonly SearchResultItem[],
  query: StructuredQuery,
): ConstraintsFilterResult<SearchResultItem> {
  // 当前保留集合
  let current = [...results];
  // 被跳过的维度标签
  const dropped: string[] = [];
  if (current.length === 0) return { results: current, dropped };
  for (const dimension of constraintDimensions(query)) {
    const kept = current.filter(dimension.predicate);
    if (kept.length > 0) {
      current = kept;
    } else {
      dropped.push(dimension.label);
    }
  }
  return { results: current, dropped };
}

// 按原始输入分组应用约束（多关键词各自持有独立约束）
export function applyResultConstraintsBySource(input: {
  // 待过滤结果
  results: readonly SearchResultItem[];
  // 原始输入 → 结构化查询
  queriesBySource: ReadonlyMap<string, StructuredQuery>;
}): ConstraintsFilterResult<SearchResultItem> {
  // 原始下标（用于恢复跨源交错顺序）
  const indexes = new Map<SearchResultItem, number>();
  // 按原始输入分组的结果
  const groups = new Map<string, SearchResultItem[]>();
  input.results.forEach((result, index) => {
    indexes.set(result, index);
    const bucket = groups.get(result.sourceInput);
    if (bucket) {
      bucket.push(result);
    } else {
      groups.set(result.sourceInput, [result]);
    }
  });
  // 保留结果及其原始下标
  const kept: Array<{ result: SearchResultItem; index: number }> = [];
  // 被跳过的约束标签
  const dropped: string[] = [];
  for (const [source, bucket] of groups) {
    const query = input.queriesBySource.get(source);
    if (!query) {
      for (const result of bucket) {
        kept.push({ result, index: indexes.get(result) ?? 0 });
      }
      continue;
    }
    const filtered = applyQueryConstraints(bucket, query);
    for (const result of filtered.results) {
      kept.push({ result, index: indexes.get(result) ?? 0 });
    }
    for (const label of filtered.dropped) {
      dropped.push(`${source}: ${label}`);
    }
  }
  kept.sort((a, b) => a.index - b.index);
  return { results: kept.map((item) => item.result), dropped };
}

// 为免费 HTML 引擎降级查询：路径型 site 降为关键词，保留裸域 site 与否定式
export function formatScraperQuery(
  query: string,
  parsed: StructuredQuery,
  syntax = GOOGLE_QUERY_SYNTAX,
): string {
  if (!parsed.hasDirectives) return query;
  const demoted = (parsed.sites ?? []).filter((site) => site.includes('/'));
  if (demoted.length === 0) {
    return formatQuery(parsed, syntax);
  }
  const downgraded: StructuredQuery = {
    ...parsed,
    sites: (parsed.sites ?? []).filter((site) => !site.includes('/')),
    terms: [...parsed.terms, ...demoted.map((text) => ({ text }))],
  };
  return formatQuery(downgraded, syntax);
}
