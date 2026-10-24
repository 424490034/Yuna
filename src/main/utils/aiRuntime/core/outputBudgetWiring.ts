/**
 * outputBudgetWiring — 把运行时事实装配为输出预算拟合的输入。
 *
 * 与 outputBudgetCore 的分工：Core 只做纯拟合计算；本模块负责从 ToolSet / 消息 /
 * 模型能力投影出 Core 需要的形状，并复用本地 token 估算作为计数器。
 */

import type { ModelMessage } from 'ai';
import { estimateMessagesTokens, estimateTokens } from './contextCompressor';
import {
  fitOutputTokensToContextWindow,
  type OutputBudgetModel,
  type OutputBudgetPrompt,
  type TokenCounter,
} from './outputBudgetCore';
import {
  countModelMessagesTokens,
  extractMessageText,
} from '../ide/chat/tokenizer/tokenizerMessageCore';
import { countTokensSync } from '../ide/chat/tokenizer/tokenizerFacade';

// info 本地估算计数器（复用字符级估算，不引入额外分词依赖）
const localTokenCounter: TokenCounter = {
  // info 累加若干文本片段
  countTokens: (fragments) => {
    let total = 0;
    for (const fragment of fragments) {
      total += estimateTokens(fragment);
    }
    return total;
  },
  // info 计数消息序列
  countMessages: (messages) => estimateMessagesTokens(messages as ModelMessage[]),
  // info 计数单条消息
  countMessage: (message) => estimateMessagesTokens([message as ModelMessage]),
};

/**
 * 构造统一计量门面计数器
 *
 * 提供模型上下文时文本计数走计量门面（按编码族路由到精确/近似/校准层），
 * 图片部分仍按既有平铺规则计价；缺省上下文时回退字符级估算。
 */
function createMeteredTokenCounter(context?: {
  modelId: string;
  vendorId?: string;
}): TokenCounter {
  if (!context?.modelId) {
    return localTokenCounter;
  }
  const counter: TokenCounter = {
    countTokens: (fragments) =>
      countTokensSync({
        modelId: context.modelId,
        vendorId: context.vendorId,
        texts: fragments,
      }).tokens,
    countMessages: (messages) =>
      countModelMessagesTokens(messages, {
        modelId: context.modelId,
        vendorId: context.vendorId,
      }),
    countMessage: (message) =>
      countTokensSync({
        modelId: context.modelId,
        vendorId: context.vendorId,
        texts: [extractMessageText(message)],
        messageCount: 1,
      }).tokens,
  };
  return counter;
}

/**
 * 工具集 → 计数片段（name/description/parameters）。
 * ToolSet 为「名称 → 工具定义」映射，需转为 Core 期望的数组形状。
 */
export function toolDefinitionFragments(tools: unknown): unknown[] {
  if (!tools || typeof tools !== 'object') return [];
  const fragments: unknown[] = [];
  for (const [name, tool] of Object.entries(tools as Record<string, unknown>)) {
    if (!tool || typeof tool !== 'object') continue;
    const record = tool as { description?: string; inputSchema?: unknown; parameters?: unknown };
    fragments.push({
      name,
      description: record.description ?? '',
      // info AI SDK 用 inputSchema，兼容旧 parameters 字段
      parameters: record.inputSchema ?? record.parameters,
    });
  }
  return fragments;
}

/** 输出预算拟合所需的运行时事实 */
export interface OutputBudgetFacts {
  // info 上下文窗口（模型能力）
  contextWindow?: number;
  // info 模型默认输出上限
  maxOutputTokens?: number;
  // info 厂商 ID（用于 OpenRouter 承载判定）
  vendorId?: string;
  // info 模型 ID（提供时文本计数走统一计量门面）
  modelId?: string;
  // info 系统提示词
  systemPrompt?: string;
  // info 工具集（ToolSet）
  tools?: unknown;
  // info 待发送消息
  messages: readonly unknown[];
  // info 调用方请求的输出上限
  maxTokens?: number;
  // info 最近一次 provider usage 锚（prompt 消息下标 + 输入 token）
  usageAnchor?: { index: number; tokens: number };
  // info 宿主在上下文窗口处停止生成（true 时不做拟合）
  stopsOutputAtContextWindow?: boolean;
  // info 始终显式发送输出上限（影响 OpenRouter 省略 cap 判定）
  alwaysSendMaxTokens?: boolean;
}

/**
 * 拟合输出上限：prompt + max_tokens 超上下文窗口时下调 max_tokens。
 * 无窗口事实时原样返回；未超窗时原样返回。
 */
export function fitRuntimeOutputTokens(facts: OutputBudgetFacts): number | undefined {
  const contextWindow = facts.contextWindow ?? 0;
  // info 无有效窗口事实：不做拟合，保持调用方原值
  if (contextWindow <= 0) return facts.maxTokens;
  const model: OutputBudgetModel = {
    maxTokens: facts.maxOutputTokens ?? facts.maxTokens ?? 0,
    contextWindow,
    // info OpenRouter 承载时省略默认 cap（由上游自限）
    isOpenRouterHost: facts.vendorId === 'openrouter',
    ...(facts.stopsOutputAtContextWindow === true ? { stopsOutputAtContextWindow: true } : {}),
    ...(facts.alwaysSendMaxTokens === true ? { alwaysSendMaxTokens: true } : {}),
  };
  const prompt: OutputBudgetPrompt = {
    systemPrompt: facts.systemPrompt ? [facts.systemPrompt] : [],
    tools: toolDefinitionFragments(facts.tools),
    messages: facts.messages,
    ...(facts.usageAnchor ? { usageAnchor: facts.usageAnchor } : {}),
  };
  // info 文本计数走统一计量门面（提供模型上下文时）；无上下文时回退字符级估算
  const counter = createMeteredTokenCounter(
    facts.modelId ? { modelId: facts.modelId, vendorId: facts.vendorId } : undefined,
  );
  return fitOutputTokensToContextWindow(model, prompt, facts.maxTokens, counter);
}
