// info 联网搜索配置 API handler
import { WebSearchConfigStore } from '../../store/ai/webSearch';
import type { WebSearchStoreConfig } from '../../store/ai/webSearch';
import {
  setProviderOverrides,
  setExecutionConfig,
  primeWebSearchConfigCache,
} from '../../../ai/tools/openclaw/web/WebSearchService';

// info 获取联网搜索配置
export async function getConfigHandler(): Promise<{ data: WebSearchStoreConfig }> {
  const config = await WebSearchConfigStore.getConfig();
  return { data: config };
}

// info 保存联网搜索配置
export async function saveConfigHandler({
  requestBody,
}: {
  requestBody: { body: WebSearchStoreConfig };
}): Promise<{ data: { ok: boolean } }> {
  const config = requestBody.body;
  await WebSearchConfigStore.saveConfig(config);

  // 保存后同步运行时缓存，避免下次搜索回读数据库
  primeWebSearchConfigCache(config);

  // 同步到 WebSearchService 运行时内存
  // 将前端配置转换为后端 providerOverrides 格式
  const overrides: Record<string, { apiKeys?: string[]; capabilities?: Record<string, { apiHost?: string }> }> = {};
  for (const provider of config.providers) {
    const override: { apiKeys?: string[]; capabilities?: Record<string, { apiHost?: string }> } = {};
    if (provider.apiKey) {
      override.apiKeys = [provider.apiKey];
    }
    if (provider.baseUrl) {
      override.capabilities = {};
      if (provider.type === 'search') {
        override.capabilities.searchKeywords = { apiHost: provider.baseUrl };
      }
      if (provider.type === 'fetch') {
        override.capabilities.fetchUrls = { apiHost: provider.baseUrl };
      }
    }
    if (Object.keys(override).length > 0) {
      overrides[provider.id] = override;
    }
  }
  setProviderOverrides(overrides);

  // 更新执行配置
  setExecutionConfig({
    maxResults: 5,
    excludeDomains: [],
    compression: { method: 'none', cutoffLimit: 2000 },
  });

  return { data: { ok: true } };
}