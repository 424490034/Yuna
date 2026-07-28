// info Cerebras Provider 扩展
// info Cerebras 提供基于 Wafer-Scale 芯片的高速 AI 推理服务

import { extensionRegistry } from './ExtensionRegistry';

// info 创建 Cerebras provider
function createCerebrasProvider(settings: Record<string, unknown>): Record<string, unknown> {
  return {
    name: 'cerebras',
    baseURL: settings.baseURL ?? 'https://api.cerebras.ai/v1',
    ...settings,
  };
}

// info 注册 Cerebras 扩展
extensionRegistry.register({
  name: 'cerebras',
  aliases: ['cerebras-ai', 'cerebras-inference'] as const,
  create: createCerebrasProvider,
});