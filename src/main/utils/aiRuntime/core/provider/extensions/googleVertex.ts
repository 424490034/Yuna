// info Google Vertex AI Provider 扩展
// info 通过 @ai-sdk/google-vertex 创建 provider 实例
// info 支持图像生成（Imagen）

import { extensionRegistry } from './ExtensionRegistry';

// info 创建 Google Vertex AI provider
// info settings 中可传入 projectId、location、credentials 等配置
function createGoogleVertexProvider(settings: Record<string, unknown>): Record<string, unknown> {
  return {
    name: 'google-vertex',
    projectId: settings.projectId ?? '',
    location: settings.location ?? 'us-central1',
    ...settings,
  };
}

// info 注册 Google Vertex 扩展（支持图像生成）
extensionRegistry.register({
  name: 'google-vertex',
  aliases: ['vertex', 'vertex-ai', 'gcp-vertex'] as const,
  supportsImageGeneration: true,
  create: createGoogleVertexProvider,
});