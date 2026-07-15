// info OpenRouter 推理内容清理 Feature
// info  src/main/ai/runtime/aiSdk/params/features/openrouterReasoning.ts
// info 移除 OpenRouter 推理内容中的 [REDACTED] 块
// info 仅在 OpenRouter Provider 时激活

import type { AiPlugin } from '../../aiCore/core/plugins/types';

import type { RequestFeature } from './RequestFeature';

// info [REDACTED] 标记常量
const REDACTED_BLOCK = '[REDACTED]';

// info 创建 OpenRouter 推理清理插件
function createOpenrouterReasoningPlugin(): AiPlugin {
  return {
    name: 'openrouter-reasoning',
    enforce: 'pre',

    // info 配置上下文：注入推理清理中间件
    configureContext: (context) => {
      const ctx = context as Record<string, unknown>;
      const middlewares = (ctx.middlewares as Record<string, unknown>[]) || [];

      // info OpenRouter 推理清理中间件
      const openrouterReasoningMiddleware: Record<string, unknown> = {
        specificationVersion: 'v3',

        // info 非流式包装：移除 reasoning 内容中的 [REDACTED]
        wrapGenerate: async ({
          doGenerate,
        }: {
          doGenerate: () => Promise<Record<string, unknown>>;
        }) => {
          const { content, ...rest } = await doGenerate();
          if (!Array.isArray(content)) return { content, ...rest };

          const modifiedContent = (
            content as Array<Record<string, unknown>>
          ).map((part) => {
            if (
              part.type === 'reasoning' &&
              typeof part.text === 'string' &&
              (part.text as string).includes(REDACTED_BLOCK)
            ) {
              return {
                ...part,
                text: (part.text as string).replace(REDACTED_BLOCK, ''),
              };
            }
            return part;
          });
          return { content: modifiedContent, ...rest };
        },

        // info 流式包装：对流 chunk 做 [REDACTED] 移除
        wrapStream: async ({
          doStream,
        }: {
          doStream: () => Promise<Record<string, unknown>>;
        }) => {
          const { stream, ...rest } = await doStream();
          if (!stream) return { stream, ...rest };

          const filtered = (stream as ReadableStream).pipeThrough(
            new TransformStream({
              transform(
                chunk: Record<string, unknown>,
                controller: TransformStreamDefaultController<
                  Record<string, unknown>
                >,
              ) {
                if (
                  chunk.type === 'reasoning-delta' &&
                  typeof chunk.delta === 'string' &&
                  (chunk.delta as string).includes(REDACTED_BLOCK)
                ) {
                  controller.enqueue({
                    ...chunk,
                    delta: (chunk.delta as string).replace(REDACTED_BLOCK, ''),
                  });
                } else {
                  controller.enqueue(chunk);
                }
              },
            }),
          );
          return { stream: filtered, ...rest };
        },
      };

      middlewares.push(openrouterReasoningMiddleware);
      ctx.middlewares = middlewares;
    },
  };
}

// info OpenRouter 推理 Feature
export const openrouterReasoningFeature: RequestFeature = {
  name: 'openrouter-reasoning',
  applies: (scope) => scope.sdkConfig?.providerId === 'openrouter',
  contributeModelAdapters: () => [createOpenrouterReasoningPlugin()],
};
