// info Provider 原生网络搜索 Feature
// info  src/main/ai/runtime/aiSdk/params/features/providerWebSearch.ts
// info 注入 Provider 原生 web_search 插件（Anthropic web_search / Gemini grounding）
// info 仅在 enableWebSearch 能力启用时激活

import type { AiPlugin } from '../../aiCore/core/plugins/types';

import type { RequestFeature } from './RequestFeature';

// info 创建 Provider 原生网络搜索插件
function createProviderWebSearchPlugin(
  config?: Record<string, unknown>,
): AiPlugin {
  return {
    name: 'provider-web-search',
    enforce: 'pre',

    // info 配置上下文：设置 webSearch 配置
    configureContext: (context) => {
      const ctx = context as Record<string, unknown>;
      if (config) {
        ctx.webSearchPluginConfig = config;
      }
      ctx.enableProviderWebSearch = true;
    },
  };
}

// info Provider 网络搜索 Feature
export const providerWebSearchFeature: RequestFeature = {
  name: 'provider-web-search',
  applies: (scope) =>
    Boolean(
      scope.capabilities?.enableWebSearch &&
      scope.capabilities?.webSearchPluginConfig,
    ),
  contributeModelAdapters: (scope) => [
    createProviderWebSearchPlugin(
      scope.capabilities?.webSearchPluginConfig as
        Record<string, unknown> | undefined,
    ),
  ],
};
