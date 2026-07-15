// info Gateway 用量归一化 Feature
// info  src/main/ai/runtime/aiSdk/params/features/gatewayUsageNormalize.ts
// info 将 Gateway 的扁平用量结构归一化为 AI SDK V3 嵌套格式
// info 仅在 gateway Provider 时激活

import type { AiPlugin } from '../../aiCore/core/plugins/types';

import type { RequestFeature } from './RequestFeature';

// info 扁平 Gateway 用量结构
interface FlatGatewayUsage {
  inputTokens?: number;
  outputTokens?: number;
  totalTokens?: number;
  reasoningTokens?: number;
  cachedInputTokens?: number;
}

// info 判断是否为扁平用量结构
function isFlatUsage(usage: unknown): usage is FlatGatewayUsage {
  if (!usage || typeof usage !== 'object') return false;
  const u = usage as Record<string, unknown>;
  // info V3 嵌套用量的 inputTokens 是对象；扁平的是数字
  return typeof u.inputTokens !== 'object' || u.inputTokens === null;
}

// info 归一化 flat 用量为 V3 嵌套格式
function normalizeUsage(flat: FlatGatewayUsage): Record<string, unknown> {
  return {
    inputTokens: {
      total: flat.inputTokens,
      noCache: undefined,
      cacheRead: flat.cachedInputTokens,
      cacheWrite: undefined,
    },
    outputTokens: {
      total: flat.outputTokens,
      text: undefined,
      reasoning: flat.reasoningTokens,
    },
  };
}

// info 创建 Gateway 用量归一化插件
function createGatewayUsageNormalizePlugin(): AiPlugin {
  return {
    name: 'gateway-usage-normalize',
    enforce: 'pre',

    // info 配置上下文：注入用量归一化中间件
    configureContext: (context) => {
      const ctx = context as Record<string, unknown>;
      const middlewares = (ctx.middlewares as Record<string, unknown>[]) || [];

      // info 用量归一化中间件
      const gatewayUsageNormalizeMiddleware: Record<string, unknown> = {
        specificationVersion: 'v3',

        // info 流式包装：对流 finish chunk 中的用量做归一化
        wrapStream: async ({
          doStream,
        }: {
          doStream: () => Promise<Record<string, unknown>>;
        }) => {
          const { stream, ...rest } = await doStream();
          if (!stream) return { stream, ...rest };

          const normalized = (stream as ReadableStream).pipeThrough(
            new TransformStream({
              transform(
                chunk: Record<string, unknown>,
                controller: TransformStreamDefaultController<
                  Record<string, unknown>
                >,
              ) {
                if (chunk.type === 'finish' && isFlatUsage(chunk.usage)) {
                  controller.enqueue({
                    ...chunk,
                    usage: normalizeUsage(chunk.usage),
                  });
                  return;
                }
                controller.enqueue(chunk);
              },
            }),
          );
          return { stream: normalized, ...rest };
        },
      };

      middlewares.push(gatewayUsageNormalizeMiddleware);
      ctx.middlewares = middlewares;
    },
  };
}

// info Gateway 用量归一化 Feature
export const gatewayUsageNormalizeFeature: RequestFeature = {
  name: 'gateway-usage-normalize',
  applies: (scope) => scope.sdkConfig?.providerId === 'gateway',
  contributeModelAdapters: () => [createGatewayUsageNormalizePlugin()],
};
