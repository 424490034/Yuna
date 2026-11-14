import { BaseWebSearchProvider } from '../base/BaseProvider';
import type {
  WebSearchProvider,
  WebSearchResponse,
  WebSearchResult,
  WebSearchExecutionConfig,
  WebSearchCapability,
  WebSearchCheckProviderResponse,
} from '../../../../_shared/webSearchTypes';
import { exaMcpContents, exaMcpSearch } from '../exaBridge';

/** Exa MCP Provider - 通过官方远程 MCP 端点调用搜索与内容抓取 */
export class ExaMcpProvider extends BaseWebSearchProvider {
  constructor(provider: WebSearchProvider) {
    super(provider);
  }

  /** 读取 MCP 端点（能力 apiHost 可覆盖默认端点） */
  private mcpEndpoint(): string {
    const cap = this.providerConfig.capabilities.find(
      (item) => item.feature === 'searchKeywords',
    );
    return cap?.apiHost?.trim() || '';
  }

  /** 搜索关键词（MCP tools/call） */
  async searchKeywords(
    input: string,
    config: WebSearchExecutionConfig,
    httpOptions?: RequestInit,
  ): Promise<WebSearchResponse> {
    this.log('info', `ExaMCP searchKeywords: query="${input}"`);
    const results = await exaMcpSearch({
      apiKey: this.resolveApiKey(true),
      mcpUrl: this.mcpEndpoint() || undefined,
      query: input,
      count: config.maxResults,
      signal: httpOptions?.signal ?? undefined,
    });
    return {
      providerId: this.providerConfig.id,
      capability: 'searchKeywords',
      inputs: [input],
      results: results.map(toWebResult),
    };
  }

  /** 抓取 URL 内容（MCP 逐链接调用） */
  async fetchUrls(
    input: string,
    _config: WebSearchExecutionConfig,
    httpOptions?: RequestInit,
  ): Promise<WebSearchResponse> {
    const apiKey = this.resolveApiKey(true);
    const urls = input
      .split(/[\s,]+/)
      .map((item) => item.trim())
      .filter(Boolean);
    const results: WebSearchResult[] = [];
    for (const url of urls) {
      const items = await exaMcpContents({
        apiKey,
        mcpUrl: this.mcpEndpoint() || undefined,
        url,
        signal: httpOptions?.signal ?? undefined,
      });
      results.push(...items.map(toWebResult));
    }
    return {
      providerId: this.providerConfig.id,
      capability: 'fetchUrls',
      inputs: urls,
      results,
    };
  }

  /** 验证连接（发起一次最小 MCP 搜索） */
  async checkProvider(_capability: WebSearchCapability): Promise<WebSearchCheckProviderResponse> {
    try {
      const apiKey = this.resolveApiKey(true);
      await exaMcpSearch({
        apiKey,
        mcpUrl: this.mcpEndpoint() || undefined,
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
