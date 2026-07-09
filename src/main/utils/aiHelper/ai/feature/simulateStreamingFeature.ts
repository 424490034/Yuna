// info 模拟流式 Feature
// info 参考 cherry-studio src/main/ai/runtime/aiSdk/params/features/simulateStreaming.ts
// info 将非流式响应转换为流式格式（使用 AI SDK 内置 simulateStreamingMiddleware）

import type { AiPlugin } from '../../aiCore/core/plugins/types';
// info simulateStreamingMiddleware 来自 ai 包
import { simulateStreamingMiddleware } from 'ai';

import type { RequestFeature } from './RequestFeature';

// info 创建模拟流式插件
function createSimulateStreamingPlugin(): AiPlugin {
  return {
    name: 'simulate-streaming',
    enforce: 'pre',

    // info 配置上下文：注入 simulateStreamingMiddleware
    configureContext: (context) => {
      const ctx = context as Record<string, unknown>;
      const middlewares = (ctx.middlewares as unknown[]) || [];
      middlewares.push(simulateStreamingMiddleware());
      ctx.middlewares = middlewares;
    }
  };
}

// info 模拟流式 Feature — 仅在非流式输出时激活
export const simulateStreamingFeature: RequestFeature = {
  name: 'simulate-streaming',
  applies: (scope) => scope.capabilities?.streamOutput === false,
  contributeModelAdapters: () => [createSimulateStreamingPlugin()]
};
