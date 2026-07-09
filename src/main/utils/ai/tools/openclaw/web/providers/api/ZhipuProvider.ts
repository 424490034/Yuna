import { BaseWebSearchProvider } from '../base/BaseProvider';
import type {
  WebSearchProvider,
  WebSearchResponse,
  WebSearchResult,
  WebSearchExecutionConfig,
  WebSearchCapability,
  WebSearchCheckProviderResponse,
} from '../../../../_shared/webSearchTypes';
import axios from 'axios';
import { AIControlModel } from '../../../../../../nodeServer/store/ai/control';
import { isZhipuModel, type ResolveRuntimeConfigParams } from '../../../../../config/runtimeConfig';
import { resolveZhipuBaseUrl } from '../../../../../config/modelProviders';

/**
 * 智普 Provider - 封装智普 web_search API
 * 复用现有智普 API Key 解析逻辑，提供网页搜索能力
 */
export class ZhipuProvider extends BaseWebSearchProvider {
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
    const apiKey = this.getZhipuApiKey();
    const baseUrl = this.getZhipuApiBaseUrl();

    const response = await axios.post(
      `${baseUrl}/web_search`,
      {
        search_query: input,
        count: config.maxResults,
      },
      {
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
        },
        timeout: 30000,
        signal: httpOptions?.signal ?? undefined,
      },
    );

    const data = response.data;
    const results: WebSearchResult[] = (data?.web_search_result || data?.data || []).map(
      (item: Record<string, unknown>, _idx: number) => ({
        title: String(item.title || ''),
        url: String(item.url || item.link || ''),
        content: String(item.content || item.snippet || item.description || ''),
        sourceInput: input,
      }),
    );

    return {
      providerId: this.providerConfig.id,
      capability: 'searchKeywords',
      inputs: [input],
      results,
    };
  }

  /**
   * 验证连接
   * @param capability - 需要检查的能力
   * @returns 验证结果
   */
  async checkProvider(_capability: WebSearchCapability): Promise<WebSearchCheckProviderResponse> {
    try {
      const apiKey = this.getZhipuApiKey();
      if (!apiKey) {
        return { valid: false, error: '智普 API Key 未配置' };
      }
      // 简单测试请求验证 API Key 有效性
      const url = `${this.getZhipuApiBaseUrl()}/web_search`;
      await axios.post(
        url,
        { search_query: 'test', count: 1 },
        {
          headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
          timeout: 10000,
        },
      );
      return { valid: true };
    } catch (error) {
      return { valid: false, error: error instanceof Error ? error.message : String(error) };
    }
  }

  /**
   * 获取智普 API Key（复用现有逻辑）
   * @returns API Key 字符串
   */
  private getZhipuApiKey(): string {
    const config = AIControlModel.query();
    const params: ResolveRuntimeConfigParams = {
      aiHelperApiKey: config.aiHelperApiKey,
      aiHelperUrl: config.aiHelperUrl,
      modelProvider: config.modelProvider,
      zhipuEndpoint: config.zhipuEndpoint,
      zhipuModelId: config.zhipuModelId,
      apiKey: config.apiKey,
      aiUrl: config.aiUrl,
      modelId: config.modelId,
      piProvider: config.piProvider,
    };

    if (isZhipuModel(params)) {
      const key = config.aiHelperApiKey?.trim();
      if (!key) {
        throw new Error('智普 API Key 未配置');
      }
      return key;
    }

    // 使用 Provider 配置的 API Key
    const key = this.resolveApiKey(true);
    if (!key) {
      throw new Error('智普 API Key 未配置');
    }
    return key;
  }

  /**
   * 获取智普 API 基础 URL
   * @returns API 基础 URL
   */
  private getZhipuApiBaseUrl(): string {
    const config = AIControlModel.query();
    return resolveZhipuBaseUrl(config.zhipuEndpoint);
  }
}