// info Anthropic Headers Feature
// info 同步自 cherry-studio src/main/ai/runtime/aiSdk/params/features/anthropicHeaders.ts
// info 为 Anthropic DIRECT 请求设置 anthropic-beta headers
// info 仅在 ANTHROPIC_MESSAGES 端点 + 非 Bedrock Provider 时激活
// info 第四轮同步：使用动态 beta 计算（addAnthropicHeaders），替换硬编码列表
// info 解决 Claude 4.5 reasoning + tool use 不发 interleaved-thinking-2025-05-14 被 400 拒绝

import type { AiPlugin } from '../../aiCore/core/plugins/types';
import { addAnthropicHeaders } from '../../../aiRuntime/core/anthropicHeaders';
import type { AssistantLike } from '../../../aiRuntime/core/anthropicHeaders';
import type { ModelLike, ProviderLike } from '../../../aiRuntime/core/modelPredicates';
import { isAnthropicModel } from '../../../aiRuntime/core/modelPredicates';
import { ENDPOINT_TYPE } from '../provider/endpoint';

import type { RequestFeature } from './RequestFeature';

// info 创建 Anthropic Headers 插件
// info 第四轮同步：接收 scope 参数以动态计算 beta 列表
function createAnthropicHeadersPlugin(scope: {
  assistant: Record<string, unknown> | undefined;
  model: Record<string, unknown>;
  provider: Record<string, unknown>;
}): AiPlugin {
  // info 预计算 beta 列表（scope 在请求生命周期内不变）
  const betas = addAnthropicHeaders(
    scope.assistant as AssistantLike | undefined,
    scope.model as ModelLike,
    scope.provider as ProviderLike,
  );

  return {
    name: 'anthropic-headers',
    enforce: 'pre',

    // info 转换参数：注入 anthropic-beta headers
    transformParams: (params: unknown, _context: unknown): unknown => {
      const p = params as Record<string, unknown>;
      // info 无 beta 标志则跳过
      if (betas.length === 0) return p;

      // info 获取现有 headers 并注入 anthropic-beta
      const existingHeaders = (p.headers ?? {}) as Record<string, string>;
      return {
        ...p,
        headers: {
          ...existingHeaders,
          'anthropic-beta': betas.join(','),
        },
      };
    },
  } as AiPlugin;
}

// info Anthropic Headers Feature
export const anthropicHeadersFeature: RequestFeature = {
  name: 'anthropic-headers',
  applies: (scope) =>
    isAnthropicModel(scope.model as ModelLike) &&
    scope.endpointType === ENDPOINT_TYPE.ANTHROPIC_MESSAGES &&
    scope.aiSdkProviderId !== 'bedrock',
  contributeModelAdapters: (scope) => [
    createAnthropicHeadersPlugin({
      assistant: scope.assistant,
      model: scope.model,
      provider: scope.provider,
    }),
  ],
};
