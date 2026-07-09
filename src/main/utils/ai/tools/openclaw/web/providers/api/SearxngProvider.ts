import { BaseWebSearchProvider } from '../base/BaseProvider';
import type { 
  WebSearchProvider, 
  WebSearchResponse, 
  WebSearchResult, 
  WebSearchExecutionConfig, 
  WebSearchCapability,
  WebSearchCheckProviderResponse 
} from '../../../../_shared/webSearchTypes';

/** SearXNG 自托管搜索 Provider */
export class SearxngProvider extends BaseWebSearchProvider {
  constructor(provider: WebSearchProvider) {
    super(provider);
  }

  /** 搜索关键词 */
  async searchKeywords(input: string, config: WebSearchExecutionConfig, httpOptions?: RequestInit): Promise<WebSearchResponse> {
    this.log('info', `SearXNG searchKeywords: query="${input}"`);

    const apiUrl = this.resolveApiUrl('searchKeywords', '/search');
    const searchParams = new URLSearchParams({
      q: input,
      format: 'json',
      categories: 'general',
      language: 'zh-CN'
    });

    // 添加搜索引擎过滤
    if (this.providerConfig.engines && this.providerConfig.engines.length > 0) {
      searchParams.set('engines', this.providerConfig.engines.join(','));
    }

    // Basic Auth
    const headers: Record<string, string> = { 'Accept': 'application/json' };
    if (this.providerConfig.basicAuthUsername && this.providerConfig.basicAuthPassword) {
      const auth = Buffer.from(`${this.providerConfig.basicAuthUsername}:${this.providerConfig.basicAuthPassword}`).toString('base64');
      headers['Authorization'] = `Basic ${auth}`;
    }

    const response = await fetch(`${apiUrl}?${searchParams.toString()}`, {
      headers,
      signal: httpOptions?.signal
    });

    if (!response.ok) {
      throw new Error(`SearXNG error: ${response.status} ${response.statusText}`);
    }

    const data = await response.json() as { results?: Array<{ title: string; url: string; content: string }> };
    const results: WebSearchResult[] = (data.results || []).map((item) => ({
      title: item.title,
      url: item.url,
      content: item.content || '',
      sourceInput: input
    }));

    return {
      providerId: this.providerConfig.id,
      capability: 'searchKeywords',
      inputs: [input],
      results
    };
  }

  /** 验证连接 */
  async checkProvider(_capability: WebSearchCapability): Promise<WebSearchCheckProviderResponse> {
    try {
      const apiUrl = this.resolveApiUrl('searchKeywords', '/search');
      const resp = await fetch(`${apiUrl}?q=test&format=json`, { signal: AbortSignal.timeout(10000) });
      if (resp.ok) {
        return { valid: true };
      }
      return { valid: false, error: `HTTP ${resp.status}: ${resp.statusText}` };
    } catch (error) {
      return { valid: false, error: error instanceof Error ? error.message : String(error) };
    }
  }
}