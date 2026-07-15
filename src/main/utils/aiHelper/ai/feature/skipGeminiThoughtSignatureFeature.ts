// info Skip Gemini 思考签名 Feature
// info  src/main/ai/runtime/aiSdk/params/features/skipGeminiThoughtSignature.ts
// info 为 Gemini 模型的 tool-call part 注入 thought_signature
// info Gemini OpenAI-compatible API 需要 thought_signature 验证

import type { AiPlugin } from '../../aiCore/core/plugins/types';

import type { RequestFeature } from './RequestFeature';

// info 魔法字符串：跳过 thought_signature 验证的必要标记
const MAGIC_STRING = 'skip_thought_signature_validator';

// info 创建 Skip Gemini 思考签名插件
function createSkipGeminiThoughtSignaturePlugin(): AiPlugin {
  return {
    name: 'skip-gemini-thought-signature',
    enforce: 'pre',

    // info 配置上下文：注入 Gemini 思考签名中间件
    configureContext: (context) => {
      const ctx = context as Record<string, unknown>;
      const middlewares = (ctx.middlewares as Record<string, unknown>[]) || [];

      // info Skip Gemini 思考签名中间件
      const skipGeminiThoughtSignatureMiddleware: Record<string, unknown> = {
        specificationVersion: 'v3',

        // info 转换参数：为 tool-call part 注入 thought_signature
        transformParams: async ({
          params,
        }: {
          params: Record<string, unknown>;
        }) => {
          const transformedParams = { ...params };

          if (
            transformedParams.prompt &&
            Array.isArray(transformedParams.prompt)
          ) {
            transformedParams.prompt = (
              transformedParams.prompt as Array<Record<string, unknown>>
            ).map((message: Record<string, unknown>) => {
              // info 仅处理 assistant 消息
              if (
                message.role !== 'assistant' ||
                !Array.isArray(message.content)
              )
                return message;

              return {
                ...message,
                content: (
                  message.content as Array<Record<string, unknown>>
                ).map((part: Record<string, unknown>) => {
                  // info 仅注入 tool-call part
                  if (part.type !== 'tool-call') return part;

                  return {
                    ...part,
                    providerOptions: {
                      ...((part.providerOptions as Record<string, unknown>) ??
                        {}),
                      openaiCompatible: {
                        ...(((part.providerOptions as Record<string, unknown>)
                          ?.openaiCompatible as Record<string, unknown>) ?? {}),
                        extra_content: {
                          google: {
                            thought_signature: MAGIC_STRING,
                          },
                        },
                      },
                    },
                  };
                }),
              };
            });
          }

          return transformedParams;
        },
      };

      middlewares.push(skipGeminiThoughtSignatureMiddleware);
      ctx.middlewares = middlewares;
    },
  };
}

// info 判断是否为 Gemini 3 模型
function isGemini3Model(modelId: string): boolean {
  const lower = modelId.toLowerCase();
  return (
    lower.includes('gemini') &&
    (lower.includes('3') || lower.includes('gemini-3'))
  );
}

// info Skip Gemini 思考签名 Feature
export const skipGeminiThoughtSignatureFeature: RequestFeature = {
  name: 'skip-gemini-thought-signature',
  applies: (scope) => isGemini3Model((scope.model?.id as string) ?? ''),
  contributeModelAdapters: () => [createSkipGeminiThoughtSignaturePlugin()],
};
