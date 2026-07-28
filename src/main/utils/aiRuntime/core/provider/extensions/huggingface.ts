// info Hugging Face Provider 扩展
// info Hugging Face 提供 Inference API 和 Inference Endpoints 服务

import { extensionRegistry } from './ExtensionRegistry';

// info 创建 Hugging Face provider
function createHuggingFaceProvider(settings: Record<string, unknown>): Record<string, unknown> {
  return {
    name: 'huggingface',
    baseURL: settings.baseURL ?? 'https://api-inference.huggingface.co',
    ...settings,
  };
}

// info 注册 Hugging Face 扩展
extensionRegistry.register({
  name: 'huggingface',
  aliases: ['hugging-face', 'hf', 'huggingface-inference'] as const,
  create: createHuggingFaceProvider,
});