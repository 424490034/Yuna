// 网页搜索 Provider ID 常量
export const WEB_SEARCH_PROVIDER_IDS = [
  'zhipu',
  'tavily',
  'searxng',
  'exa',
  'exa-mcp',
  'bocha',
  'querit',
  'fetch',
  'jina',
  'deepseek',
] as const;

// 网页搜索 Provider 类型
export type WebSearchProviderId = (typeof WEB_SEARCH_PROVIDER_IDS)[number];

// 网页搜索 Provider 类型（api 或 mcp）
export const WEB_SEARCH_PROVIDER_TYPES = ['api', 'mcp'] as const;

// 网页搜索 Provider 类型值
export type WebSearchProviderType = (typeof WEB_SEARCH_PROVIDER_TYPES)[number];

// 网页搜索能力常量
export const WEB_SEARCH_CAPABILITIES = ['searchKeywords', 'fetchUrls'] as const;

// 网页搜索能力类型
export type WebSearchCapability = (typeof WEB_SEARCH_CAPABILITIES)[number];

// 网页搜索结果（通用格式）
export interface WebSearchResult {
  /** 结果标题 */
  title: string;
  /** 结果 URL */
  url: string;
  /** 结果内容 */
  content: string;
  /** 产生该结果的原始输入（query 或 url） */
  sourceInput: string;
}

// 失败搜索源详情（部分成功时随响应上报）
export interface WebSearchFailureDetail {
  /** 失败源 ID */
  providerId: string;
  /** 失败原因（已折叠空白） */
  message: string;
}

// 网页搜索响应
export interface WebSearchResponse {
  /** Provider ID（多源并行时为首个成功源） */
  providerId: WebSearchProviderId;
  /** 多源并行时有产出的成功源 id 列表（保序；单源场景缺省） */
  providerIds?: WebSearchProviderId[];
  /** 使用的能力 */
  capability: WebSearchCapability;
  /** 原始输入列表 */
  inputs: string[];
  /** 搜索结果列表 */
  results: WebSearchResult[];
  /** 失败源详情（部分成功时也上报，便于区分主源与兜底源） */
  failures?: WebSearchFailureDetail[];
}

// 网页搜索关键词请求
export interface WebSearchSearchKeywordsRequest {
  /** 指定 Provider（不指定则用默认） */
  providerId?: WebSearchProviderId;
  /** 关键词列表 */
  keywords: string[];
}

// 网页抓取 URL 请求
export interface WebSearchFetchUrlsRequest {
  /** 指定 Provider（不指定则用默认） */
  providerId?: WebSearchProviderId;
  /** URL 列表 */
  urls: string[];
}

// 网页搜索 Provider 预设配置（只读）
export interface WebSearchProviderPresetConfig {
  /** 显示名称 */
  name: string;
  /** Provider 类型 */
  type: WebSearchProviderType;
  /** 能力列表 */
  capabilities: Array<{
    /** 能力名称 */
    feature: WebSearchCapability;
    /** API Host（可选） */
    apiHost?: string;
  }>;
}

// 网页搜索 Provider 完整配置（预设+覆盖合并后）
export interface WebSearchProvider {
  /** Provider ID */
  id: WebSearchProviderId;
  /** 显示名称 */
  name: string;
  /** Provider 类型 */
  type: WebSearchProviderType;
  /** 能力列表 */
  capabilities: Array<{
    feature: WebSearchCapability;
    apiHost?: string;
  }>;
  /** API Keys（支持多 Key 轮换） */
  apiKeys: string[];
  /** 搜索引擎列表（SearXNG 专用） */
  engines?: string[];
  /** Basic Auth 用户名 */
  basicAuthUsername?: string;
  /** Basic Auth 密码 */
  basicAuthPassword?: string;
}

// 网页搜索 Provider 覆盖配置（用户自定义）
export interface WebSearchProviderOverride {
  /** API Keys 覆盖 */
  apiKeys?: string[];
  /** 能力配置覆盖 */
  capabilities?: Partial<Record<WebSearchCapability, { apiHost?: string }>>;
  /** 搜索引擎覆盖 */
  engines?: string[];
  /** Basic Auth 用户名 */
  basicAuthUsername?: string;
  /** Basic Auth 密码 */
  basicAuthPassword?: string;
}

// Provider 覆盖集合
export type WebSearchProviderOverrides = Partial<
  Record<WebSearchProviderId, WebSearchProviderOverride>
>;

// 网页搜索执行配置
export interface WebSearchExecutionConfig {
  /** 最大结果数 */
  maxResults: number;
  /** 排除的域名列表 */
  excludeDomains: string[];
  /** 压缩配置 */
  compression: WebSearchCompressionConfig;
  /** 检索硬超时（秒；1~300，缺省 60） */
  timeoutSeconds?: number;
  /** 多源并行搜索开关（未显式指定 providerId 时并发查询全部已配置源；缺省开启） */
  multiSource?: boolean;
}

// 网页搜索压缩配置
export interface WebSearchCompressionConfig {
  /** 压缩方法 */
  method: 'none' | 'cutoff';
  /** 截断字符限制 */
  cutoffLimit: number;
}

// 检查 Provider 请求
export interface WebSearchCheckProviderRequest {
  /** Provider 完整配置 */
  provider: WebSearchProvider;
  /** 需要检查的能力 */
  capability?: WebSearchCapability;
}

// 检查 Provider 响应
export interface WebSearchCheckProviderResponse {
  /** 是否有效 */
  valid: boolean;
  /** 错误信息 */
  error?: string;
}

// 厂商原生搜索配置
export interface CherryWebSearchConfig {
  /** 最大结果数 */
  maxResults: number;
  /** 排除的域名列表 */
  excludeDomains: string[];
}

// Provider 驱动类型（工厂产出）
export type WebSearchProviderDriver = {
  /** Provider ID */
  providerId: WebSearchProviderId;
  /** Provider 完整配置 */
  provider: WebSearchProvider;
  /** 搜索关键词（可选实现） */
  searchKeywords?: (
    input: string,
    config: WebSearchExecutionConfig,
    httpOptions?: RequestInit,
  ) => Promise<WebSearchResponse>;
  /** 抓取 URL 内容（可选实现） */
  fetchUrls?: (
    input: string,
    config: WebSearchExecutionConfig,
    httpOptions?: RequestInit,
  ) => Promise<WebSearchResponse>;
  /** 验证 Provider 连接 */
  checkProvider?: (
    capability: WebSearchCapability,
  ) => Promise<WebSearchCheckProviderResponse>;
};