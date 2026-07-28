// info Groq Provider 扩展
// info Groq 提供低延迟的 AI 推理服务，兼容 OpenAI API 格式

import { extensionRegistry } from './ExtensionRegistry';

// info 创建 Groq provider
function createGroqProvider(settings: Record<string, unknown>): Record<string, unknown> {
  return {
    name: 'groq',
    baseURL: settings.baseURL ?? 'https://api.groq.com/openai/v1',
    ...settings,
  };
}

// info 注册 Groq 扩展
extensionRegistry.register({
  name: 'groq',
  aliases: ['groq-cloud'] as const,
  create: createGroqProvider,
});