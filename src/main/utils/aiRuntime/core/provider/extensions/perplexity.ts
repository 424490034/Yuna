// info Perplexity AI Provider 扩展
// info Perplexity 提供基于搜索增强的 AI 问答服务

import { extensionRegistry } from './ExtensionRegistry';

// info 创建 Perplexity provider
function createPerplexityProvider(settings: Record<string, unknown>): Record<string, unknown> {
  return {
    name: 'perplexity',
    baseURL: settings.baseURL ?? 'https://api.perplexity.ai',
    ...settings,
  };
}

// info 注册 Perplexity 扩展
extensionRegistry.register({
  name: 'perplexity',
  aliases: ['perplexity-ai', 'pplx'] as const,
  create: createPerplexityProvider,
});