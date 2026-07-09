// info Provider 原生 URL 上下文 Feature
// info 参考 cherry-studio src/main/ai/runtime/aiSdk/params/features/providerUrlContext.ts
// info 注入 Provider 原生 URL 上下文插件（Gemini URL context）
// info 仅在 enableUrlContext 能力启用时激活

import type { AiPlugin } from '../../aiCore/core/plugins/types';

import type { RequestFeature } from './RequestFeature';

// info 创建 Provider 原生 URL 上下文插件
function createProviderUrlContextPlugin(): AiPlugin {
  return {
    name: 'provider-url-context',
    enforce: 'pre',

    // info 配置上下文：启用 URL 上下文
    configureContext: (context) => {
      const ctx = context as Record<string, unknown>;
      ctx.enableProviderUrlContext = true;
    }
  };
}

// info Provider URL 上下文 Feature
export const providerUrlContextFeature: RequestFeature = {
  name: 'provider-url-context',
  applies: (scope) => Boolean(scope.capabilities?.enableUrlContext),
  contributeModelAdapters: () => [createProviderUrlContextPlugin()]
};
