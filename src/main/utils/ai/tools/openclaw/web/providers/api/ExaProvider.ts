import { BaseWebSearchProvider } from '../base/BaseProvider';
import type { 
  WebSearchProvider, 
  WebSearchResponse, 
  WebSearchResult, 
  WebSearchExecutionConfig, 
  WebSearchCapability,
  WebSearchCheckProviderResponse 
} from '../../../../_shared/webSearchTypes';

/** Exa AI 搜索 Provider */
export class ExaProvider extends BaseWebSearchProvider {
  constructor(provider: WebSearchProvider) {
    super(provider);
  }

  /** 搜索关键词 */
  async searchKeywords(input: string, config: WebSearchExecutionConfig, httpOptions?: RequestInit): Promise<WebSearchResponse> {
    this.log('info', `Exa searchKeywords: query="${input}"`);

    const apiUrl = this.resolveApiUrl('searchKeywords', '/search');
    const apiKey = this.resolveApiKey();

    const response = await fetch(apiUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': apiKey
      },
      body: JSON.stringify({
        query: input,
        numResults: config.maxResults,
        type: 'auto',
        contents: { text: true }
      }),
      signal: httpOptions?.signal
    });

    if (!response.ok) {
      throw new Error(`Exa API error: ${response.status} ${response.statusText}`);
    }

    const data = await response.json() as { results?: Array<{ title: string; url: string; text: string }> };
    const results: WebSearchResult[] = (data.results || []).map((item) => ({
      title: item.title,
      url: item.url,
      content: item.text || '',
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
        return { valid: false, error: 'Exa API Key 未配置' };
      }
      const url = this.resolveApiUrl('searchKeywords', '/search');
      const resp = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-api-key': apiKey },
        body: JSON.stringify({ query: 'test', numResults: 1 })
      });
      return { valid: resp.ok, error: resp.ok ? undefined : `HTTP ${resp.status}` };
    } catch (error) {
      return { valid: false, error: error instanceof Error ? error.message : String(error) };
    }
  }
}