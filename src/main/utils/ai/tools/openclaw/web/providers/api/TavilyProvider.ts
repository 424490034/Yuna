import { BaseWebSearchProvider } from '../base/BaseProvider';
import type { 
  WebSearchProvider, 
  WebSearchResponse, 
  WebSearchResult, 
  WebSearchExecutionConfig, 
  WebSearchCapability,
  WebSearchCheckProviderResponse 
} from '../../../../_shared/webSearchTypes';

// Tavily Provider - 调用 Tavily Search API
export class TavilyProvider extends BaseWebSearchProvider {
  constructor(provider: WebSearchProvider) {
    super(provider);
  }

  async searchKeywords(input: string, config: WebSearchExecutionConfig, httpOptions?: RequestInit): Promise<WebSearchResponse> {
    this.log('info', `Tavily searchKeywords: query="${input}"`);
    
    const apiUrl = this.resolveApiUrl('searchKeywords', '/search');
    const apiKey = this.resolveApiKey();

    const response = await fetch(apiUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`
      },
      body: JSON.stringify({
        query: input,
        max_results: config.maxResults,
        search_depth: 'basic',
        include_answer: false
      }),
      signal: httpOptions?.signal
    });

    if (!response.ok) {
      throw new Error(`Tavily API error: ${response.status} ${response.statusText}`);
    }

    const data = await response.json() as { results?: Array<{ title: string; url: string; content: string }> };
    
    const results: WebSearchResult[] = (data.results || []).map((item) => ({
      title: item.title,
      url: item.url,
      content: item.content,
      sourceInput: input
    }));

    return {
      providerId: this.providerConfig.id,
      capability: 'searchKeywords',
      inputs: [input],
      results
    };
  }

  async checkProvider(_capability: WebSearchCapability): Promise<WebSearchCheckProviderResponse> {
    try {
      const apiKey = this.resolveApiKey(true);
      if (!apiKey) {
        return { valid: false, error: 'Tavily API Key 未配置' };
      }
      const url = this.resolveApiUrl('searchKeywords', '/search');
      const resp = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
        body: JSON.stringify({ query: 'test', max_results: 1 })
      });
      return { valid: resp.ok, error: resp.ok ? undefined : `HTTP ${resp.status}` };
    } catch (error) {
      return { valid: false, error: error instanceof Error ? error.message : String(error) };
    }
  }
}