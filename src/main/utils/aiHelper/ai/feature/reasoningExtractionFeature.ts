// info 推理提取 Feature
// info  src/main/ai/runtime/aiSdk/params/features/reasoningExtraction.ts
// info 从文本通道中提取 <think> 标签内的推理内容到 reasoning-delta 块
// info 使用 AI SDK 内置 extractReasoningMiddleware

import type { AiPlugin } from '../../aiCore/core/plugins/types';
// info extractReasoningMiddleware 来自 ai 包
import { extractReasoningMiddleware } from 'ai';

import type { RequestFeature } from './RequestFeature';

// info 支持内联推理提取的 AI SDK Provider ID 集合
const INLINE_REASONING_PROVIDER_IDS: ReadonlySet<string> = new Set([
  'openai',
  'openai-chat',
  'openai-compatible',
  'azure',
  'azure-responses',
]);

// info 创建推理提取插件
function createReasoningExtractionPlugin(tagName: string): AiPlugin {
  return {
    name: 'reasoning-extraction',
    enforce: 'pre',

    // info 配置上下文：注入 extractReasoningMiddleware
    configureContext: (context) => {
      const ctx = context as Record<string, unknown>;
      const middlewares = (ctx.middlewares as unknown[]) || [];
      middlewares.push(extractReasoningMiddleware({ tagName }));
      ctx.middlewares = middlewares;
    },
  };
}

// info 获取推理标签名（从模型 ID 推断）
function getReasoningTagName(modelId: string): string {
  const lower = modelId.toLowerCase();
  if (lower.includes('deepseek') || lower.includes('qwen')) return 'think';
  return 'thinking';
}

// info 推理提取 Feature — 在 simulateStreaming 之前运行
export const reasoningExtractionFeature: RequestFeature = {
  name: 'reasoning-extraction',
  applies: (scope) => INLINE_REASONING_PROVIDER_IDS.has(scope.aiSdkProviderId),
  contributeModelAdapters: (scope) => [
    createReasoningExtractionPlugin(
      getReasoningTagName((scope.model?.id as string) ?? ''),
    ),
  ],
};
