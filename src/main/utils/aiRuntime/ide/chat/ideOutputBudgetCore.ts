/**
 * ideOutputBudgetCore — IDE 主对话发送侧的输出预算拟合决策。
 *
 * 与 core/outputBudgetWiring 的分工：本模块只回答「本轮发往 provider 的 max_tokens 取多少」，
 * 决策优先级：
 *  1. 思考约束（Anthropic thinking 要求 max_tokens 高于 budget_tokens）存在时原样返回约束值，不拟合；
 *  2. 无有效窗口事实（<= 0）时原样返回调用方上限；
 *  3. 其余按「窗口 − prompt 估算 − 64 头寸」拟合，下限 1024（未超窗时原样返回）。
 */

import type { ModelMessage } from 'ai';
import { fitRuntimeOutputTokens } from '../../core/outputBudgetWiring';

/** IDE 发送侧输出预算输入 */
export interface IdeSendOutputBudgetInput {
  // info 上下文窗口（轮次窗口解析链结果）
  contextWindowTokens: number;
  // info 调用方请求的输出上限（模型条目解析值）
  requestedMaxOutputTokens?: number;
  // info 思考约束抬升后的输出上限（存在时优先，不参与拟合）
  thinkingConstraintMaxOutputTokens?: number;
  // info 系统提示词正文
  systemPrompt?: string;
  // info 工具集（ToolSet）
  tools?: unknown;
  // info 本轮待发送消息
  messages: readonly ModelMessage[];
  // info 厂商 ID（OpenRouter 承载判定）
  vendorId?: string;
  // info 模型 ID（提供时文本计数走统一计量门面）
  modelId?: string;
}

/**
 * 解析本轮实际发送的输出上限。
 * 思考约束优先（既有语义不变）；其余走窗口拟合防 provider 400。
 */
export function resolveIdeSendMaxOutputTokens(
  input: IdeSendOutputBudgetInput,
): number | undefined {
  // info 思考约束：官方 API 要求 max_tokens > budget_tokens，拟合压破约束会触发 400
  if (input.thinkingConstraintMaxOutputTokens) {
    return input.thinkingConstraintMaxOutputTokens;
  }
  return fitRuntimeOutputTokens({
    contextWindow: input.contextWindowTokens,
    maxOutputTokens: input.requestedMaxOutputTokens,
    vendorId: input.vendorId,
    modelId: input.modelId,
    systemPrompt: input.systemPrompt,
    tools: input.tools,
    messages: input.messages,
    maxTokens: input.requestedMaxOutputTokens,
  });
}
