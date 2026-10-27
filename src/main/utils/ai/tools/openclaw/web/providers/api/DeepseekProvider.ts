import { BaseWebSearchProvider } from '../base/BaseProvider';
import type {
  WebSearchProvider,
  WebSearchResponse,
  WebSearchResult,
  WebSearchExecutionConfig,
  WebSearchCapability,
  WebSearchCheckProviderResponse,
} from '../../../../_shared/webSearchTypes';

/** DeepSeek Search API 单条结果形状（仅取映射所需字段） */
interface DeepseekSearchItem {
  title?: unknown;
  url?: unknown;
  snippet?: unknown;
  summary?: unknown;
  content?: unknown;
}

/** DeepSeek Search API 响应形状 */
interface DeepseekSearchResponse {
  results?: DeepseekSearchItem[];
}

/** DeepSeek Fetch API 响应形状 */
interface DeepseekFetchResponse {
  title?: unknown;
  content?: unknown;
}

/**
 * DeepSeek Provider - 封装 DeepSeek Search/Fetch API（内置搜索引擎）
 * 同一 API Key 同时提供关键词搜索与单页抓取两种能力
 */
export class DeepseekProvider extends BaseWebSearchProvider {
  constructor(provider: WebSearchProvider) {
    super(provider);
  }

  /**
   * 搜索关键词
   * @param input - 搜索关键词
   * @param config - 搜索执行配置
   * @param httpOptions - HTTP 请求选项
   * @returns 搜索响应
   */
  async searchKeywords(input: string, config: WebSearchExecutionConfig, httpOptions?: RequestInit): Promise<WebSearchResponse> {
    this.log('info', `searchKeywords: query="${input}"`);
    const apiUrl = this.resolveApiUrl('searchKeywords', '/v1/tools/search');
    const apiKey = this.resolveApiKey();

    const response = await fetch(apiUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        query: input,
        count: config.maxResults,
        need_content: true,
      }),
      signal: httpOptions?.signal,
    });

    if (!response.ok) {
      throw new Error(`DeepSeek Search API error: ${response.status} ${response.statusText}`);
    }

    const data = (await response.json()) as DeepseekSearchResponse;
    const results: WebSearchResult[] = (data.results ?? []).map((item) => ({
      title: String(item.title ?? ''),
      url: String(item.url ?? ''),
      // info 正文优先：content（need_content 开启时）> summary（模型阅读向摘要）> snippet（展示向摘要）
      content: String(item.content || item.summary || item.snippet || ''),
      sourceInput: input,
    }));

    return {
      providerId: this.providerConfig.id,
      capability: 'searchKeywords',
      inputs: [input],
      results,
    };
  }

  /**
   * 抓取单页内容（返回 Markdown 正文）
   * @param input - 页面 URL
   * @param _config - 抓取执行配置（DeepSeek Fetch API 无需分页/压缩参数）
   * @param httpOptions - HTTP 请求选项
   * @returns 抓取响应
   */
  async fetchUrls(input: string, _config: WebSearchExecutionConfig, httpOptions?: RequestInit): Promise<WebSearchResponse> {
    this.log('info', `fetchUrls: url="${input}"`);
    const apiUrl = this.resolveApiUrl('fetchUrls', '/v1/tools/fetch');
    const apiKey = this.resolveApiKey();

    const response = await fetch(apiUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({ url: input }),
      signal: httpOptions?.signal,
    });

    if (!response.ok) {
      throw new Error(`DeepSeek Fetch API error: ${response.status} ${response.statusText}`);
    }

    const data = (await response.json()) as DeepseekFetchResponse;
    const results: WebSearchResult[] = [
      {
        title: String(data.title ?? ''),
        url: input,
        content: String(data.content ?? ''),
        sourceInput: input,
      },
    ];

    return {
      providerId: this.providerConfig.id,
      capability: 'fetchUrls',
      inputs: [input],
      results,
    };
  }

  /**
   * 验证连接
   * @param _capability - 需要检查的能力（搜索/抓取共用同一 Key）
   * @returns 验证结果
   */
  async checkProvider(_capability: WebSearchCapability): Promise<WebSearchCheckProviderResponse> {
    try {
      const apiKey = this.resolveApiKey(true);
      if (!apiKey) {
        return { valid: false, error: 'DeepSeek API Key 未配置' };
      }
      // 简单测试请求验证 API Key 有效性
      const url = this.resolveApiUrl('searchKeywords', '/v1/tools/search');
      const resp = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({ query: 'test', count: 1 }),
      });
      return { valid: resp.ok, error: resp.ok ? undefined : `HTTP ${resp.status}` };
    } catch (error) {
      return { valid: false, error: error instanceof Error ? error.message : String(error) };
    }
  }
}
