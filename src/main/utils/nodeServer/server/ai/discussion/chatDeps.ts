// info 语音讨论回合默认依赖实现：模型解析 + ai 包 streamText/generateText 包装
// info 真实现与核心逻辑分离：chat.ts 保持纯流程可测，本文件只在生产接线时引用
import { generateText, streamText } from 'ai';
import { resolveIdeModelRuntimeConfig } from '../../../../aiRuntime/ide/chat/ideChatService';
import { createLanguageModel } from '../../../../aiRuntime/core/modelFactory';
import type { DiscussionTurnDeps } from './chat';

/** 解析默认模型运行时配置；失败抛错由调用方转 llm-error（无参调用走默认模型回退链） */
function resolveModelConfig() {
  const resolution = resolveIdeModelRuntimeConfig();
  if (!resolution.ok) {
    throw new Error(`model-resolve-failed: ${resolution.error}`);
  }
  return resolution.config;
}

/** 默认依赖：aiRuntime 默认模型解析 + ai 包流式/单次生成（getter 惰性求值，随模型切换刷新） */
export const defaultDiscussionTurnDeps: DiscussionTurnDeps = {
  streamText: (params) => {
    const config = resolveModelConfig();
    const result = streamText({
      model: createLanguageModel(config),
      system: params.system,
      messages: params.messages,
      abortSignal: params.abortSignal,
    });
    // info textStream 异步迭代转 text-delta 事件流（讨论回合统一形状）
    return mapTextStream(result.textStream);
  },
  generateOnce: async (params) => {
    const config = resolveModelConfig();
    // info messages 为对话历史（Rail 提取/变更检测需要看到上下文）；prompt 与 messages 互斥，历史在前则走 messages 通道
    const res = await generateText({
      model: createLanguageModel(config),
      system: params.system,
      ...(params.messages && params.messages.length > 0
        ? { messages: [...params.messages, { role: 'user' as const, content: params.prompt }] }
        : { prompt: params.prompt }),
      maxOutputTokens: 512,
      abortSignal: params.abortSignal,
    });
    return res.text;
  },
  // info 模型标签 getter：调用时才解析，避免模块加载期抛错与模型切换后过期
  getModelLabel: () => resolveModelConfig().modelId,
};

/** 将 ai 包 textStream 转为讨论回合的 text-delta 异步迭代 */
async function* mapTextStream(
  textStream: AsyncIterable<string>,
): AsyncIterable<{ type: 'text-delta'; textDelta: string }> {
  for await (const delta of textStream) {
    yield { type: 'text-delta', textDelta: delta };
  }
}
