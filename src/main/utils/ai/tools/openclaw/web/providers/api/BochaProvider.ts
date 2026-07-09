import { BaseWebSearchProvider } from '../base/BaseProvider';
import type { 
  WebSearchProvider, 
  WebSearchResponse, 
  WebSearchResult, 
  WebSearchExecutionConfig, 
  WebSearchCapability,
  WebSearchCheckProviderResponse 
} from '../../../../_shared/webSearchTypes';

/** Bocha AI 搜索 Provider */
export class BochaProvider extends BaseWebSearchProvider {
  constructor(provider: WebSearchProvider) {
    super(provider);
  }

  /** 搜索关键词 */
  async searchKeywords(input: string, config: WebSearchExecutionConfig, httpOptions?: RequestInit): Promise<WebSearchResponse> {
    this.log('info', `Bocha searchKeywords: query="${input}"`);

    const apiUrl = this.resolveApiUrl('searchKeywords', '/api/search');
    const apiKey = this.resolveApiKey();

    const response = await fetch(apiUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`
      },
      body: JSON.stringify({
        query: input,
        count: config.maxResults
      }),
      signal: httpOptions?.signal
    });

    if (!response.ok) {
      throw new Error(`Bocha API error: ${response.status} ${response.statusText}`);
    }

    const data = await response.json() as { data?: { results?: Array<{ title: string; url: string; content: string }> } };
    const items = data?.data?.results || [];
    const results: WebSearchResult[] = items.map((item) => ({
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
      const apiKey = this.resolveApiKey(true);
      if (!apiKey) {
        return { valid: false, error: 'Bocha API Key 未配置' };
      }
      return { valid: true };
    } catch (error) {
      return { valid: false, error: error instanceof Error ? error.message : String(error) };
    }
  }
}