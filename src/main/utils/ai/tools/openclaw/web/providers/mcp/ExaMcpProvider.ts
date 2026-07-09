import { BaseWebSearchProvider } from '../base/BaseProvider';
import type { 
  WebSearchProvider, 
  WebSearchResponse, 
  WebSearchResult, 
  WebSearchExecutionConfig, 
  WebSearchCapability,
  WebSearchCheckProviderResponse 
} from '../../../../_shared/webSearchTypes';

/** Exa MCP Provider - 通过 MCP 协议调用 Exa 搜索 */
export class ExaMcpProvider extends BaseWebSearchProvider {
  constructor(provider: WebSearchProvider) {
    super(provider);
  }

  /** 搜索关键词（通过 MCP 协议） */
  async searchKeywords(input: string, config: WebSearchExecutionConfig, httpOptions?: RequestInit): Promise<WebSearchResponse> {
    this.log('info', `ExaMCP searchKeywords: query="${input}"`);

    // MCP 协议调用（占位，待实现 MCP 传输层）
    // 当前回退到直接 HTTP 调用
    const apiUrl = this.resolveApiUrl('searchKeywords', '/search');
    const apiKey = this.resolveApiKey(true);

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
      throw new Error(`ExaMCP error: ${response.status} ${response.statusText}`);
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
    return { valid: true, error: 'MCP 协议 Provider 暂不支持连接验证' };
  }
}