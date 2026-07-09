import { BaseWebSearchProvider } from '../base/BaseProvider';
import type { 
  WebSearchProvider, 
  WebSearchResponse, 
  WebSearchResult, 
  WebSearchExecutionConfig, 
  WebSearchCapability,
  WebSearchCheckProviderResponse 
} from '../../../../_shared/webSearchTypes';

// Jina Provider - 同时支持 searchKeywords (s.jina.ai) 和 fetchUrls (r.jina.ai)
export class JinaProvider extends BaseWebSearchProvider {
  constructor(provider: WebSearchProvider) {
    super(provider);
  }

  async searchKeywords(input: string, config: WebSearchExecutionConfig, httpOptions?: RequestInit): Promise<WebSearchResponse> {
    this.log('info', `Jina searchKeywords: query="${input}"`);
    
    const apiKey = this.resolveApiKey(true);
    const host = this.resolveApiUrl('searchKeywords', '').replace(/\/$/, '');
    
    const response = await fetch(`${host}/${encodeURIComponent(input)}`, {
      headers: {
        'Accept': 'application/json',
        Authorization: `Bearer ${apiKey}`
      },
      signal: httpOptions?.signal
    });

    if (!response.ok) {
      throw new Error(`Jina search error: ${response.status} ${response.statusText}`);
    }

    const data = await response.json() as { data?: Array<{ title: string; url: string; content: string }> };
    
    const results: WebSearchResult[] = (data.data || []).map((item) => ({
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

  async fetchUrls(input: string, config: WebSearchExecutionConfig, httpOptions?: RequestInit): Promise<WebSearchResponse> {
    this.log('info', `Jina fetchUrls: url="${input}"`);
    
    const apiKey = this.resolveApiKey(true);
    const host = this.resolveApiUrl('fetchUrls', '').replace(/\/$/, '');
    
    const response = await fetch(`${host}/${input}`, {
      headers: {
        'Accept': 'text/markdown',
        Authorization: `Bearer ${apiKey}`,
        'X-Return-Format': 'markdown'
      },
      signal: httpOptions?.signal
    });

    if (!response.ok) {
      throw new Error(`Jina fetch error: ${response.status} ${response.statusText}`);
    }

    const content = await response.text();
    
    // 从响应头获取标题，或从 URL 提取
    const title = response.headers.get('x-title') || input.split('/').pop() || input;

    return {
      providerId: this.providerConfig.id,
      capability: 'fetchUrls',
      inputs: [input],
      results: [{
        title,
        url: input,
        content,
        sourceInput: input
      }]
    };
  }

  async checkProvider(_capability: WebSearchCapability): Promise<WebSearchCheckProviderResponse> {
    try {
      const apiKey = this.resolveApiKey(true);
      if (!apiKey) {
        return { valid: false, error: 'Jina API Key 未配置' };
      }
      return { valid: true };
    } catch (error) {
      return { valid: false, error: error instanceof Error ? error.message : String(error) };
    }
  }
}