import type { WebSearchProvider, WebSearchProviderId, WebSearchCapability, WebSearchCheckProviderResponse } from '../../../../_shared/webSearchTypes';
import { aiLogger } from '../../../../../../logger';

/**
 * 网页搜索 Provider 抽象基类
 * 提供 API URL 解析、API Key 轮换、JSON 响应解析等基础功能
 */
export abstract class BaseWebSearchProvider {
  /** 当前 Provider 配置 */
  protected readonly providerConfig: WebSearchProvider;
  /** API Key 使用索引（用于轮换） */
  private currentKeyIndex = 0;

  constructor(provider: WebSearchProvider) {
    this.providerConfig = provider;
  }

  /** 获取 Provider ID */
  get providerId(): WebSearchProviderId {
    return this.providerConfig.id;
  }

  /** 公开 Provider 完整配置（满足 WebSearchProviderDriver 接口要求） */
  get provider(): WebSearchProvider {
    return this.providerConfig;
  }

  /**
   * 构建完整 API URL
   * @param capability - 搜索能力
   * @param path - API 路径
   * @returns 完整 URL
   */
  protected resolveApiUrl(capability: WebSearchCapability, path: string): string {
    const capConfig = this.providerConfig.capabilities.find((c) => c.feature === capability);
    const host = capConfig?.apiHost || '';
    if (!host) {
      throw new Error(`${this.providerConfig.id}: API host not configured for capability ${capability}`);
    }
    const base = host.replace(/\/+$/, '');
    const apiPath = path.startsWith('/') ? path : '/' + path;
    return base + apiPath;
  }

  /**
   * 获取当前轮换位置的 API Key
   * @param required - 是否必须（为 true 时无 Key 则抛错）
   * @returns API Key 字符串
   */
  protected resolveApiKey(required = true): string {
    // 过滤空 Key
    const keys = this.providerConfig.apiKeys.filter((k) => k.trim() !== '');
    if (keys.length === 0) {
      if (required) {
        throw new Error(`${this.providerConfig.id}: API Key is required but not configured`);
      }
      return '';
    }
    // 单 Key 直接返回
    if (keys.length === 1) {
      return keys[0];
    }
    // 多 Key 轮换
    const key = keys[this.currentKeyIndex % keys.length];
    this.currentKeyIndex++;
    return key;
  }

  /** 读取可用 API Key 数量（含去空） */
  getApiKeyCount(): number {
    return this.providerConfig.apiKeys.filter((key) => key.trim() !== '').length;
  }

  /** 重置轮转下标（手动重试前回到首个 Key） */
  resetApiKeyRotation(): void {
    this.currentKeyIndex = 0;
  }

  /**
   * 验证 Provider 配置
   * @param capability - 需要的能力
   * @returns 验证结果
   */
  abstract checkProvider(capability: WebSearchCapability): Promise<WebSearchCheckProviderResponse>;

  /** 内部日志 */
  protected log(level: 'info' | 'warn' | 'error', message: string): void {
    const prefix = `[webSearch:${this.providerConfig.id}]`;
    aiLogger[level](`${prefix} ${message}`);
  }
}