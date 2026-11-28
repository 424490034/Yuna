// info 语音讨论回合默认依赖实现：模型解析 + ai 包 streamText/generateText 包装
// info 真实现与核心逻辑分离：chat.ts 保持纯流程可测，本文件只在生产接线时引用
// info 工具接入：webSearch/webFetch 经 ai SDK 原生多步循环（stopWhen 限步），文本增量只含正文，TTS 切句天然兼容
import { generateText, streamText, stepCountIs, type Tool } from 'ai';
import { resolveIdeModelRuntimeConfig } from '../../../../aiRuntime/ide/chat/ideChatService';
import { createLanguageModel } from '../../../../aiRuntime/core/modelFactory';
import { resolveToolInputSchema } from '../../../../ai/tools/_shared/schemaResolver';
import type { AnyAgentTool } from '../../../../ai/tools/_shared/toolTypes';
import { webSearchTool } from '../../../../ai/tools/openclaw/web/webSearchTool';
import { webFetchTool } from '../../../../ai/tools/openclaw/webFetch/tool';
import type { DiscussionTurnDeps } from './chat';

/** 单轮内最大工具步数（搜索+抓取一般 2~3 步，留余量防跑飞） */
const DISCUSSION_MAX_TOOL_STEPS = 4;

/** AnyAgentTool → ai 包 Tool 转换（与 tools/index.ts convertToAiTool 同构：schema 归一 + execute 透传） */
function toAiTool(tool: AnyAgentTool<unknown>): Tool {
  return {
    description: tool.description,
    inputSchema: resolveToolInputSchema(tool.parameters),
    execute: async (input: unknown) => tool.execute(input),
  } as unknown as Tool;
}

/** 讨论可用基础工具集（内置网页查询 + 网页抓取；轻量只读，无文件系统/命令类工具） */
const discussionTools: Record<string, Tool> = {
  webSearch: toAiTool(webSearchTool as unknown as AnyAgentTool<unknown>),
  webFetch: toAiTool(webFetchTool as unknown as AnyAgentTool<unknown>),
};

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
      // info 多步工具循环：模型按需 webSearch/webFetch 后继续生成；textStream 只含文本增量
      tools: discussionTools,
      stopWhen: stepCountIs(DISCUSSION_MAX_TOOL_STEPS),
      abortSignal: params.abortSignal,
      // info 重试由传输层兜底，关闭 SDK 层重试防叠加（与 ideChatService 同口径）
      maxRetries: 0,
    });
    // info fullStream 异步迭代转回合事件流（text-delta 正文 + tool-call 状态步）
    return mapTurnStream(result.fullStream);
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

/** 回合流块（讨论回合统一形状：文本增量 + 工具调用步） */
type TurnStreamChunk = { type: 'text-delta'; textDelta: string } | { type: 'tool-call'; toolName: string };

/** 将 ai 包 fullStream 转为回合事件流（text-delta 与 tool-call，其余块丢弃） */
async function* mapTurnStream(fullStream: AsyncIterable<unknown>): AsyncIterable<TurnStreamChunk> {
  for await (const part of fullStream) {
    // info 文本增量块：正文流（字幕/TTS 源）
    if ((part as { type?: string }).type === 'text-delta') {
      const textDelta = (part as { textDelta?: unknown }).textDelta;
      if (typeof textDelta === 'string') {
        yield { type: 'text-delta', textDelta };
      }
    } else if ((part as { type?: string }).type === 'tool-call') {
      // info 工具调用块：仅取工具名做状态广播
      const toolName = (part as { toolName?: unknown }).toolName;
      if (typeof toolName === 'string') {
        yield { type: 'tool-call', toolName };
      }
    }
  }
}
