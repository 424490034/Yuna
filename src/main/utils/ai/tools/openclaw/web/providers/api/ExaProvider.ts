import { BaseWebSearchProvider } from '../base/BaseProvider';
import type {
  WebSearchProvider,
  WebSearchResponse,
  WebSearchResult,
  WebSearchExecutionConfig,
  WebSearchCapability,
  WebSearchCheckProviderResponse,
} from '../../../../_shared/webSearchTypes';
import { exaContentsRest, exaSearchRest, normalizeExaBase } from '../exaBridge';

/** Exa AI 搜索 Provider（REST 搜索 + 内容抓取） */
export class ExaProvider extends BaseWebSearchProvider {
  constructor(provider: WebSearchProvider) {
    super(provider);
  }

  /** 读取 API 根地址（能力 apiHost 可覆盖默认根） */
  private apiBase(): string {
    const cap = this.providerConfig.capabilities.find(
      (item) => item.feature === 'searchKeywords',
    );
    return normalizeExaBase(cap?.apiHost);
  }

  /** 搜索关键词 */
  async searchKeywords(
    input: string,
    config: WebSearchExecutionConfig,
    httpOptions?: RequestInit,
  ): Promise<WebSearchResponse> {
    this.log('info', `Exa searchKeywords: query="${input}"`);
    const results = await exaSearchRest({
      apiKey: this.resolveApiKey(true),
      baseUrl: this.apiBase(),
      query: input,
      count: config.maxResults,
      excludeDomains: config.excludeDomains,
      signal: httpOptions?.signal ?? undefined,
    });
    return {
      providerId: this.providerConfig.id,
      capability: 'searchKeywords',
      inputs: [input],
      results: results.map(toWebResult),
    };
  }

  /** 抓取 URL 内容（REST /contents） */
  async fetchUrls(
    input: string,
    _config: WebSearchExecutionConfig,
    httpOptions?: RequestInit,
  ): Promise<WebSearchResponse> {
    const urls = input
      .split(/[\s,]+/)
      .map((item) => item.trim())
      .filter(Boolean);
    const results = await exaContentsRest({
      apiKey: this.resolveApiKey(true),
      baseUrl: this.apiBase(),
      urls,
      signal: httpOptions?.signal ?? undefined,
    });
    return {
      providerId: this.providerConfig.id,
      capability: 'fetchUrls',
      inputs: urls,
      results: results.map(toWebResult),
    };
  }

  /** 验证连接 */
  async checkProvider(_capability: WebSearchCapability): Promise<WebSearchCheckProviderResponse> {
    try {
      const apiKey = this.resolveApiKey(true);
      await exaSearchRest({
        apiKey,
        baseUrl: this.apiBase(),
        query: 'test',
        count: 1,
      });
      return { valid: true };
    } catch (error) {
      return {
        valid: false,
        error: error instanceof Error ? error.message : String(error),
      };
    }
  }
}

/** 桥接结果转统一搜索结果 */
function toWebResult(item: {
  title: string;
  url: string;
  content: string;
  sourceInput: string;
}): WebSearchResult {
  return {
    title: item.title,
    url: item.url,
    content: item.content,
    sourceInput: item.sourceInput,
  };
}
