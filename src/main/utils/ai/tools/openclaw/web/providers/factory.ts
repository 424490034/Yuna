import type { WebSearchProvider, WebSearchProviderDriver } from '../../../_shared/webSearchTypes';
import { WEB_SEARCH_PROVIDER_REGISTRY } from './registry';
import { aiLogger } from '../../../../../logger';

/**
 * 创建 WebSearch Provider 实例
 * @param provider - Provider 配置（预设+覆盖合并后）
 * @returns Provider 驱动实例
 */
export function createWebSearchProvider(provider: WebSearchProvider): WebSearchProviderDriver {
  const ProviderConstructor = WEB_SEARCH_PROVIDER_REGISTRY[provider.id];
  if (!ProviderConstructor) {
    aiLogger.error(`[webSearch] Unknown provider: ${provider.id}`);
    throw new Error(`Unknown web search provider: ${provider.id}`);
  }
  return new ProviderConstructor(provider);
}

/**
 * 检查 Provider 是否支持指定能力
 * @param provider - Provider 配置
 * @param capability - 需要检查的能力
 * @returns 是否支持
 */
export function providerSupportsCapability(provider: WebSearchProvider, capability: string): boolean {
  return provider.capabilities.some((c) => c.feature === capability);
}

/**
 * 获取 Provider 的能力配置
 * @param provider - Provider 配置
 * @param capability - 能力
 * @returns 能力配置
 */
export function getProviderCapabilityConfig(provider: WebSearchProvider, capability: string): { apiHost?: string } | undefined {
  return provider.capabilities.find((c) => c.feature === capability);
}