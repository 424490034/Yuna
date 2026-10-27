import type { WebSearchProviderId, WebSearchProvider, WebSearchProviderDriver } from '../../../_shared/webSearchTypes';
import { ZhipuProvider } from './api/ZhipuProvider';
import { TavilyProvider } from './api/TavilyProvider';
import { SearxngProvider } from './api/SearxngProvider';
import { ExaProvider } from './api/ExaProvider';
import { ExaMcpProvider } from './mcp/ExaMcpProvider';
import { BochaProvider } from './api/BochaProvider';
import { QueritProvider } from './api/QueritProvider';
import { FetchProvider } from './api/FetchProvider';
import { JinaProvider } from './api/JinaProvider';
import { DeepseekProvider } from './api/DeepseekProvider';

/**
 * Provider 构造函数类型
 */
type WebSearchProviderConstructor = new (provider: WebSearchProvider) => WebSearchProviderDriver;

/**
 * WebSearch Provider 注册表
 * 映射 Provider ID → Provider 实现类
 */
export const WEB_SEARCH_PROVIDER_REGISTRY: Record<WebSearchProviderId, WebSearchProviderConstructor> = {
  zhipu: ZhipuProvider,
  tavily: TavilyProvider,
  searxng: SearxngProvider,
  exa: ExaProvider,
  'exa-mcp': ExaMcpProvider,
  bocha: BochaProvider,
  querit: QueritProvider,
  fetch: FetchProvider,
  jina: JinaProvider,
  deepseek: DeepseekProvider,
};