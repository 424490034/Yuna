import { BaseWebSearchProvider } from '../base/BaseProvider';
import type { 
  WebSearchProvider, 
  WebSearchResponse, 
  WebSearchResult, 
  WebSearchExecutionConfig, 
  WebSearchCapability,
  WebSearchCheckProviderResponse 
} from '../../../../_shared/webSearchTypes';

/** Querit 搜索 Provider */
export class QueritProvider extends BaseWebSearchProvider {
  constructor(provider: WebSearchProvider) {
    super(provider);
  }

  /** 搜索关键词 */
  async searchKeywords(input: string, config: WebSearchExecutionConfig, httpOptions?: RequestInit): Promise<WebSearchResponse> {
    this.log('info', `Querit searchKeywords: query="${input}"`);

    const apiUrl = this.resolveApiUrl('searchKeywords', '/v1/search');
    const apiKey = this.resolveApiKey(true);

    const response = await fetch(apiUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`
      },
      body: JSON.stringify({
        query: input,
        limit: config.maxResults
      }),
      signal: httpOptions?.signal
    });

    if (!response.ok) {
      throw new Error(`Querit API error: ${response.status} ${response.statusText}`);
    }

    const data = await response.json() as { results?: Array<{ title: string; url: string; snippet: string }> };
    const results: WebSearchResult[] = (data.results || []).map((item) => ({
      title: item.title,
      url: item.url,
      content: item.snippet || '',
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
      const apiKey = this.resolveApiKey(true);
      if (!apiKey) {
        return { valid: false, error: 'Querit API Key 未配置' };
      }
      return { valid: true };
    } catch (error) {
      return { valid: false, error: error instanceof Error ? error.message : String(error) };
    }
  }
}