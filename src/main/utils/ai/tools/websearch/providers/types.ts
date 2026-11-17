/**
 * websearch 新引擎统一类型定义
 * 搜索源接口、解析后搜索请求与错误分类
 */

// 搜索结果项（引擎内部统一格式）
export interface SearchResultItem {
  // 结果标题
  title: string;
  // 结果 URL
  url: string;
  // 结果内容/摘要
  content: string;
  // 产生该结果的原始输入（query 或 url）
  sourceInput: string;
  // 结果发布时间（可缺失；用于日期约束兜底过滤）
  publishedDate?: string;
}

// 解析后的搜索请求（供各搜索源消费）
export interface ParsedSearchRequest {
  // 回拼后的查询文本（按源方言生成）
  query: string;
  // 结构化查询（含全部约束字段）
  parsed: import('../query').StructuredQuery;
  // site: 限定站点列表
  sites: string[];
  // -site: 排除站点列表
  excludedSites: string[];
  // after: 起始日期（ISO）
  after?: string;
  // before: 截止日期（ISO）
  before?: string;
  // lang: 语言标签
  lang?: string;
  // 期望结果数量
  count: number;
  // 取消信号
  signal?: AbortSignal;
  // 硬超时（毫秒）
  timeoutMs: number;
  // API Key（从 providerOverrides 读取）
  apiKey?: string;
  // 实例地址（如 searxng / ollama）
  baseUrl?: string;
}

// 搜索源接口（新引擎各源统一实现）
export interface SearchProvider {
  // 源 ID（与 providerOverrides 键对应）
  id: string;
  // 显示名称
  label: string;
  // 是否必需 API Key（用于链路筛选）
  requiresKey: boolean;
  // 执行搜索，返回结果列表
  search(parsed: ParsedSearchRequest): Promise<SearchResultItem[]>;
}

// 源失败分类：retriable=可降级换源（鉴权/限流），fatal=直接报错
export type ProviderErrorKind = 'retriable' | 'fatal';

// 源错误（携带分类与 HTTP 状态，驱动引擎降级决策）
export class ProviderSearchError extends Error {
  // 源 ID
  readonly providerId: string;
  // 失败分类
  readonly kind: ProviderErrorKind;
  // HTTP 状态码（如可提取）
  readonly status?: number;

  constructor(providerId: string, message: string, kind: ProviderErrorKind, status?: number) {
    super(`[${providerId}] ${message}`);
    this.name = 'ProviderSearchError';
    this.providerId = providerId;
    this.kind = kind;
    this.status = status;
  }
}

// 触发降级的 HTTP 状态（401/403 鉴权失败、402 额度耗尽、429 限流）
const FALLBACK_STATUSES = new Set([401, 402, 403, 429]);

// 将 HTTP 状态与网络异常归类为源错误（触发降级与否）
export function classifyProviderFailure(providerId: string, status: number, body: string): ProviderSearchError {
  if (FALLBACK_STATUSES.has(status)) {
    return new ProviderSearchError(providerId, `HTTP ${status}: ${body.slice(0, 200)}`, 'retriable', status);
  }
  return new ProviderSearchError(providerId, `HTTP ${status}: ${body.slice(0, 200)}`, 'fatal', status);
}

// 将任意异常包装为源错误（网络异常/超时可降级换源）
export function wrapProviderFailure(providerId: string, error: unknown): ProviderSearchError {
  if (error instanceof ProviderSearchError) return error;
  const message = error instanceof Error ? error.message : String(error);
  return new ProviderSearchError(providerId, message, 'retriable');
}

// 未知值安全取字符串（空白折叠，空值返回 undefined）
export function asText(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const text = value.replace(/\s+/g, ' ').trim();
  return text.length > 0 ? text : undefined;
}

// 未知值安全取 URL（仅接受 http/https）
export function asUrl(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  try {
    const url = new URL(value);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return undefined;
    return url.toString();
  } catch {
    return undefined;
  }
}
