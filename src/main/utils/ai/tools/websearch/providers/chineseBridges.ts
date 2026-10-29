/**
 * 中文搜索源桥接：zhipu / bocha / querit
 * 薄适配器，复用 openclaw/web 现有 Provider 的 HTTP 逻辑，仅做请求转换
 */
import type { ParsedSearchRequest, SearchProvider, SearchResultItem } from '../providers/types';
import { wrapProviderFailure } from '../providers/types';
import { mergeWebSearchProviderPreset, WEB_SEARCH_PROVIDER_PRESET_MAP } from '../../openclaw/web/utils/config';
import { ZhipuProvider } from '../../openclaw/web/providers/api/ZhipuProvider';
import { BochaProvider } from '../../openclaw/web/providers/api/BochaProvider';
import { QueritProvider } from '../../openclaw/web/providers/api/QueritProvider';
import type { WebSearchExecutionConfig } from '../../_shared/webSearchTypes';
import { withHardTimeout } from './http';

// 桥接默认返回条数（结果数量由引擎在映射后截断）
const BRIDGE_MAX_RESULTS = 20;

// 将 ParsedSearchRequest 转为旧 Provider 所需的执行配置
function toBridgeConfig(parsed: ParsedSearchRequest): WebSearchExecutionConfig {
  return {
    maxResults: Math.max(parsed.count, BRIDGE_MAX_RESULTS),
    excludeDomains: parsed.excludedSites,
    compression: { method: 'none', cutoffLimit: 2000 },
  };
}

// 构造旧 Provider 所需的 WebSearchProvider 配置（预设 + 覆盖合并）
function buildBridgeProviderConfig(id: 'zhipu' | 'bocha' | 'querit', parsed: ParsedSearchRequest) {
  const preset = WEB_SEARCH_PROVIDER_PRESET_MAP[id];
  return mergeWebSearchProviderPreset(preset, {
    apiKeys: parsed.apiKey ? [parsed.apiKey] : [],
    capabilities: parsed.baseUrl ? { searchKeywords: { apiHost: parsed.baseUrl } } : undefined,
  });
}

// 从旧 WebSearchResponse 中提取结果项
function toEngineResults(
  response: { results: Array<{ title: string; url: string; content: string }> },
  sourceInput: string,
  count: number,
): SearchResultItem[] {
  return response.results.slice(0, count).map((item) => ({
    title: item.title,
    url: item.url,
    content: item.content,
    sourceInput,
  }));
}

// 智谱搜索桥接（复用 ZhipuProvider HTTP 逻辑）
export class ZhipuBridgeProvider implements SearchProvider {
  // 源 ID
  readonly id = 'zhipu';
  // 显示名称
  readonly label = 'Zhipu';
  // 需要 API Key
  readonly requiresKey = true;

  // 执行搜索：转发到旧 ZhipuProvider.searchKeywords
  async search(parsed: ParsedSearchRequest): Promise<SearchResultItem[]> {
    try {
      const driver = new ZhipuProvider(buildBridgeProviderConfig('zhipu', parsed));
      const response = await driver.searchKeywords(parsed.query, toBridgeConfig(parsed), {
        // 与原生源一致：调用方取消信号与 15s 硬超时合并
        signal: withHardTimeout(parsed.signal, parsed.timeoutMs),
      });
      return toEngineResults(response, parsed.parsed.raw, parsed.count);
    } catch (error) {
      throw wrapProviderFailure(this.id, error);
    }
  }
}

// Bocha 搜索桥接（复用 BochaProvider HTTP 逻辑）
export class BochaBridgeProvider implements SearchProvider {
  // 源 ID
  readonly id = 'bocha';
  // 显示名称
  readonly label = 'Bocha';
  // 需要 API Key
  readonly requiresKey = true;

  // 执行搜索：转发到旧 BochaProvider.searchKeywords
  async search(parsed: ParsedSearchRequest): Promise<SearchResultItem[]> {
    try {
      const driver = new BochaProvider(buildBridgeProviderConfig('bocha', parsed));
      const response = await driver.searchKeywords(parsed.query, toBridgeConfig(parsed), {
        // 与原生源一致：调用方取消信号与 15s 硬超时合并
        signal: withHardTimeout(parsed.signal, parsed.timeoutMs),
      });
      return toEngineResults(response, parsed.parsed.raw, parsed.count);
    } catch (error) {
      throw wrapProviderFailure(this.id, error);
    }
  }
}

// Querit 搜索桥接（复用 QueritProvider HTTP 逻辑）
export class QueritBridgeProvider implements SearchProvider {
  // 源 ID
  readonly id = 'querit';
  // 显示名称
  readonly label = 'Querit';
  // 需要 API Key
  readonly requiresKey = true;

  // 执行搜索：转发到旧 QueritProvider.searchKeywords
  async search(parsed: ParsedSearchRequest): Promise<SearchResultItem[]> {
    try {
      const driver = new QueritProvider(buildBridgeProviderConfig('querit', parsed));
      const response = await driver.searchKeywords(parsed.query, toBridgeConfig(parsed), {
        // 与原生源一致：调用方取消信号与 15s 硬超时合并
        signal: withHardTimeout(parsed.signal, parsed.timeoutMs),
      });
      return toEngineResults(response, parsed.parsed.raw, parsed.count);
    } catch (error) {
      throw wrapProviderFailure(this.id, error);
    }
  }
}
