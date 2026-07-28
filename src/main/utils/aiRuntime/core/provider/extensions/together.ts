// info Together AI Provider 扩展
// info Together AI 提供多种开源模型的推理服务

import { extensionRegistry } from './ExtensionRegistry';

// info 创建 Together AI provider
function createTogetherProvider(settings: Record<string, unknown>): Record<string, unknown> {
  return {
    name: 'together',
    baseURL: settings.baseURL ?? 'https://api.together.xyz/v1',
    ...settings,
  };
}

// info 注册 Together AI 扩展
extensionRegistry.register({
  name: 'together',
  aliases: ['together-ai', 'together-xyz'] as const,
  create: createTogetherProvider,
});