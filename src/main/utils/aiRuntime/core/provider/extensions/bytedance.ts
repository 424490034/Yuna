// info ByteDance (火山引擎) Provider 扩展
// info 通过火山引擎方舟平台提供 AI 模型推理服务

import { extensionRegistry } from './ExtensionRegistry';

// info 创建 ByteDance provider
function createByteDanceProvider(settings: Record<string, unknown>): Record<string, unknown> {
  return {
    name: 'bytedance',
    baseURL: settings.baseURL ?? 'https://ark.cn-beijing.volces.com/api/v3',
    ...settings,
  };
}

// info 注册 ByteDance 扩展
extensionRegistry.register({
  name: 'bytedance',
  aliases: ['volcengine', 'volcano-engine', '火山引擎', '豆包'] as const,
  create: createByteDanceProvider,
});