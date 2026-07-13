// info Qwen 思考模式 Feature
// info  src/main/ai/runtime/aiSdk/params/features/qwenThinking.ts
// info 为不支持 enable_thinking 参数的 Qwen 模型通过 /think 后缀控制思考模式

import type { AiPlugin } from '../../aiCore/core/plugins/types';

import type { RequestFeature } from './RequestFeature';

// info 创建 Qwen 思考插件
// info 根据 enableThinking 标志追加 /think 或 /no_think 后缀
function createQwenThinkingPlugin(enableThinking: boolean): AiPlugin {
  const suffix = enableThinking ? ' /think' : ' /no_think';
  const oppositeSuffix = enableThinking ? '/no_think' : '/think';

  return {
    name: 'qwen-thinking',
    enforce: 'pre',

    // info 转换参数：为 user 消息的所有 text 部分追加思考后缀
    transformParams: (params: unknown, _context: unknown): unknown => {
      const p = params as Record<string, unknown>;
      if (!p.prompt || !Array.isArray(p.prompt)) return p;

      const messages = (p.prompt as Array<Record<string, unknown>>).map(
        (message: Record<string, unknown>) => {
          // info 仅处理用户消息
          if (message.role !== 'user' || !Array.isArray(message.content))
            return message;

          const content = message.content as Array<Record<string, unknown>>;
          const newContent = content.map((part: Record<string, unknown>) => {
            if (part.type === 'text' && typeof part.text === 'string') {
              const text = part.text as string;
              // info 已有思考后缀的消息不追加
              if (!text.endsWith('/think') && !text.endsWith('/no_think')) {
                return { ...part, text: text + suffix };
              }
              // info 已有相反后缀的消息替换
              if (text.endsWith(oppositeSuffix)) {
                return {
                  ...part,
                  text: text.slice(0, -oppositeSuffix.length) + suffix,
                };
              }
            }
            return part;
          });

          return { ...message, content: newContent };
        },
      );

      return { ...p, prompt: messages };
    },
  } as AiPlugin;
}

// info 判断模型是否为支持思考 token 的 Qwen 模型
function isSupportedThinkingTokenQwenModel(modelId: string): boolean {
  const lower = modelId.toLowerCase();
  return (
    lower.includes('qwen') &&
    !lower.includes('qwen3.5') &&
    !lower.includes('qwen3-7') &&
    !lower.includes('qwen3-8') &&
    !lower.includes('qwen3-9')
  );
}

// info Qwen 思考 Feature
export const qwenThinkingFeature: RequestFeature = {
  name: 'qwen-thinking',
  applies: (scope) => {
    const modelId = (scope.model?.id as string) ?? '';
    const providerId = (scope.provider?.id as string) ?? '';

    // info 仅在非 Ollama Provider + 支持的 Qwen 模型时激活
    return (
      Boolean(scope.assistant) &&
      providerId !== 'ollama' &&
      isSupportedThinkingTokenQwenModel(modelId)
    );
  },
  contributeModelAdapters: (scope) => {
    const assistant = scope.assistant ?? {};
    const settings = (assistant?.settings as Record<string, unknown>) ?? {};
    const enableThinking = settings?.reasoning_effort !== undefined;

    return [createQwenThinkingPlugin(enableThinking)];
  },
};
