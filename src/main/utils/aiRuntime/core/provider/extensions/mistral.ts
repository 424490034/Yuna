// info Mistral AI Provider 扩展
// info Mistral 提供自研的高性能开源和商业模型

import { extensionRegistry } from './ExtensionRegistry';

// info 创建 Mistral provider
function createMistralProvider(settings: Record<string, unknown>): Record<string, unknown> {
  return {
    name: 'mistral',
    baseURL: settings.baseURL ?? 'https://api.mistral.ai/v1',
    ...settings,
  };
}

// info 注册 Mistral 扩展
extensionRegistry.register({
  name: 'mistral',
  aliases: ['mistral-ai', 'mistralai'] as const,
  create: createMistralProvider,
});