// info 模型参数 Feature
// info 同步自 cherry-studio src/main/ai/runtime/aiSdk/params/features/modelParams.ts
// info 注入 temperature / topP / maxOutputTokens 到请求参数
// info enforce = 'pre' 确保基础参数先写入，后续 Feature 可在此基础上修改
// info 第四轮同步：使用 modelParameters.ts 的能力感知函数，替换简单透传
// info 解决：Claude 4.7/Gemini 3/reasoning 模型参数兼容问题

import type { AiPlugin } from '../../aiCore/core/plugins/types';
import {
  getMaxTokens,
  getTemperature,
  getTopP,
  type AssistantLike,
} from '../../../aiRuntime/core/modelParameters';
import type { ModelLike, ProviderLike } from '../../../aiRuntime/core/modelPredicates';

import type { RequestFeature } from './RequestFeature';

// info 创建模型参数插件
// info 第四轮同步：使用能力感知函数解析参数
function createModelParamsPlugin(scope: {
  assistant: Record<string, unknown> | undefined;
  model: Record<string, unknown>;
  provider: Record<string, unknown>;
}): AiPlugin {
  const assistant = scope.assistant as AssistantLike | undefined;
  const model = scope.model as ModelLike;
  const provider = scope.provider as ProviderLike;

  return {
    name: 'model-params',
    enforce: 'pre',

    transformParams: (params: unknown, _context: unknown): unknown => {
      const p = params as Record<string, unknown>;

      // info 能力感知解析 temperature
      const temperature = getTemperature(assistant, model);
      if (temperature !== undefined) {
        p.temperature = temperature;
      }

      // info 能力感知解析 topP
      const topP = getTopP(assistant, model);
      if (topP !== undefined) {
        p.topP = topP;
      }

      // info 能力感知解析 maxOutputTokens（含 Claude thinking budget 减法）
      const maxOutputTokens = getMaxTokens(assistant, model, provider);
      if (maxOutputTokens !== undefined) {
        p.maxOutputTokens = maxOutputTokens;
      }

      return p;
    },
  } as AiPlugin;
}

export const modelParamsFeature: RequestFeature = {
  name: 'model-params',
  applies: (scope) => Boolean(scope.assistant),
  contributeModelAdapters: (scope) => [
    createModelParamsPlugin({
      assistant: scope.assistant,
      model: scope.model,
      provider: scope.provider,
    }),
  ],
};
