// info 推理参数映射 — reasoning_effort → provider 特定参数
// info 同步自 cherry-studio src/main/ai/utils/reasoning.ts（精简版，1100+ 行 → 核心 provider 映射）
// info 按 provider/model 将 reasoning_effort 转换为 provider 真实参数形态
// info 解决：UI 切换 reasoning_effort 无效（无法转成 provider 真实参数）
// info
// info 适配差异：
// info   - cherry-studio 覆盖 Bedrock/OpenRouter/nvidia/silicon/dashscope/together/cerebras/poe 等 provider 特殊路径
// info   - yuan-platform 聚焦 OpenAI/Anthropic/Gemini/xAI/Ollama/Qwen/DeepSeek 核心 provider
// info   - ZAI 路径已由 compat/providerStreamCompat.ts:wrapZaiRequestBody 处理
// info   - Qwen /think 后缀已由 qwenThinkingFeature.ts 处理
// info   - OpenRouter [REDACTED] 清理已由 openrouterReasoningFeature.ts 处理

import type { ModelLike, ProviderLike } from './modelPredicates';
import {
  isAnthropicModel,
  isClaude46SeriesModel,
  isClaude47SeriesModel,
  isClaudeReasoningModel,
  isDeepSeekModel,
  isGeminiModel,
  isGrokModel,
  isOpenAIModel,
  isOpenAIReasoningModel,
  isSupportedReasoningEffortGrokModel,
  isSupportedReasoningEffortModel,
  isSupportedThinkingTokenClaudeModel,
  isSupportedThinkingTokenDeepSeekModel,
  isSupportedThinkingTokenGeminiModel,
  isSupportedThinkingTokenModel,
  isSupportedThinkingTokenQwenModel,
} from './modelPredicates';
import { getThinkingBudget } from './reasoningBudget';
import { isDisabledReasoningEffort } from './reasoningConstants';

// info 推理参数结果 — 包含各 provider 的推理参数形态
export interface ReasoningParams {
  // info OpenAI 风格 reasoning_effort（o-series/GPT-5）
  reasoningEffort?: string;
  // info Anthropic thinking config
  thinking?: { type: 'enabled' | 'disabled'; budget_tokens?: number };
  // info Gemini thinkingConfig
  thinkingConfig?: { thinkingBudget?: number };
  // info Ollama think 标志
  think?: boolean;
  // info xAI Grok reasoning_effort（与 OpenAI 类似但独立字段）
  reasoningEffortXai?: string;
  // info DeepSeek reasoning_effort
  reasoningEffortDeepSeek?: string;
}

// info 解析推理参数的输入
export interface ReasoningParamsInput {
  model: ModelLike;
  provider: ProviderLike;
  reasoningEffort: string | undefined;
  maxTokens?: number;
}

// info 主入口 — 按 provider/model 分发到具体函数
// info 返回 undefined 表示该模型/provider 不需要推理参数
export function getReasoningParams(input: ReasoningParamsInput): ReasoningParams | undefined {
  const { model, provider, reasoningEffort, maxTokens } = input;

  // info 关闭思考语义 → 返回 disabled 状态
  if (isDisabledReasoningEffort(reasoningEffort)) {
    return getDisabledReasoningParams(model);
  }

  // info 按 provider/model 分发
  if (isOpenAIModel(model) || isOpenAIReasoningModel(model)) {
    return getOpenAIReasoningParams(model, reasoningEffort);
  }

  if (isAnthropicModel(model) || isClaudeReasoningModel(model)) {
    return getAnthropicReasoningParams(model, reasoningEffort, maxTokens);
  }

  if (isGeminiModel(model)) {
    return getGeminiReasoningParams(model, reasoningEffort, maxTokens);
  }

  if (isGrokModel(model)) {
    return getXAIReasoningParams(model, reasoningEffort);
  }

  if (isDeepSeekModel(model)) {
    return getDeepSeekReasoningParams(model, reasoningEffort);
  }

  // info Ollama provider + 支持思考的模型
  if (isOllamaProvider(provider) && isSupportedThinkingTokenModel(model)) {
    return { think: true };
  }

  return undefined;
}

// info 获取"关闭思考"状态的参数
function getDisabledReasoningParams(model: ModelLike): ReasoningParams | undefined {
  if (isClaudeReasoningModel(model)) {
    return { thinking: { type: 'disabled' } };
  }
  if (isGeminiModel(model) && isSupportedThinkingTokenGeminiModel(model)) {
    return { thinkingConfig: { thinkingBudget: 0 } };
  }
  // info OpenAI/o-series 无法关闭 reasoning（固定 reasoning 模型）
  return undefined;
}

// info OpenAI o-series/GPT-5 reasoning_effort 参数
function getOpenAIReasoningParams(
  model: ModelLike,
  reasoningEffort: string | undefined,
): ReasoningParams | undefined {
  if (!isOpenAIReasoningModel(model) && !isSupportedReasoningEffortModel(model)) {
    return undefined;
  }
  // info OpenAI 接受 'minimal'/'low'/'medium'/'high'
  // info 'auto'/'default' 不设置（让模型用默认行为）
  if (reasoningEffort === 'auto' || reasoningEffort === 'default') {
    return undefined;
  }
  return { reasoningEffort };
}

// info Anthropic Claude thinking 参数
function getAnthropicReasoningParams(
  model: ModelLike,
  reasoningEffort: string | undefined,
  maxTokens?: number,
): ReasoningParams | undefined {
  if (!isSupportedThinkingTokenClaudeModel(model)) {
    return undefined;
  }

  // info Claude 4.6 adaptive thinking 无 budgetTokens
  if (isClaude46SeriesModel(model)) {
    return { thinking: { type: 'enabled' } };
  }

  // info Claude 4.7 拒绝 budgetTokens
  if (isClaude47SeriesModel(model)) {
    return { thinking: { type: 'enabled' } };
  }

  // info Claude 3.7/4/4.5 — 计算 budget_tokens
  const modelId = String(model.id ?? '');
  const budget = getThinkingBudget(maxTokens, reasoningEffort, modelId);
  if (budget) {
    return { thinking: { type: 'enabled', budget_tokens: budget } };
  }

  return { thinking: { type: 'enabled' } };
}

// info Gemini thinkingConfig 参数
function getGeminiReasoningParams(
  model: ModelLike,
  reasoningEffort: string | undefined,
  maxTokens?: number,
): ReasoningParams | undefined {
  if (!isSupportedThinkingTokenGeminiModel(model)) {
    return undefined;
  }

  const modelId = String(model.id ?? '');
  const budget = getThinkingBudget(maxTokens, reasoningEffort, modelId);
  if (budget) {
    return { thinkingConfig: { thinkingBudget: budget } };
  }

  return undefined;
}

// info xAI Grok reasoning_effort 参数
function getXAIReasoningParams(
  model: ModelLike,
  reasoningEffort: string | undefined,
): ReasoningParams | undefined {
  if (!isSupportedReasoningEffortGrokModel(model)) {
    return undefined;
  }
  if (reasoningEffort === 'auto' || reasoningEffort === 'default') {
    return undefined;
  }
  return { reasoningEffortXai: reasoningEffort };
}

// info DeepSeek reasoning_effort 参数
function getDeepSeekReasoningParams(
  model: ModelLike,
  reasoningEffort: string | undefined,
): ReasoningParams | undefined {
  if (!isSupportedThinkingTokenDeepSeekModel(model)) {
    return undefined;
  }
  // info DeepSeek 接受 reasoning_effort 字段
  return { reasoningEffortDeepSeek: reasoningEffort };
}

// info 判断是否为 Ollama provider
function isOllamaProvider(provider: ProviderLike): boolean {
  const id = String(provider?.id ?? '').toLowerCase();
  return id === 'ollama';
}

// info 获取推理 tag 名 — 用于 extractReasoningMiddleware
// info 同步自 cherry-studio getReasoningTagName
export function getReasoningTagName(modelId: string): string | undefined {
  const lower = modelId.toLowerCase();

  // info DeepSeek R1 使用 <think> tag
  if (lower.includes('deepseek-r') || lower.includes('deepseek-reasoner')) {
    return 'think';
  }

  // info Qwen 使用 <think> tag
  if (isSupportedThinkingTokenQwenModel(lower)) {
    return 'think';
  }

  // info Doubao 使用 <think> tag
  if (lower.includes('doubao') && (lower.includes('thinking') || lower.includes('seed'))) {
    return 'think';
  }

  // info GLM 使用 <think> tag
  if (lower.includes('glm') && lower.includes('thinking')) {
    return 'think';
  }

  return undefined;
}

// info 从 assistant 设置提取自定义参数
// info 同步自 cherry-studio getCustomParameters
export function getCustomParameters(assistant: { settings?: Record<string, unknown> } | undefined): Record<string, unknown> {
  const settings = assistant?.settings;
  if (!settings) return {};

  const customParams = (settings.customParameters as Record<string, unknown>) ?? {};
  if (typeof customParams !== 'object' || customParams === null) return {};

  return customParams;
}
