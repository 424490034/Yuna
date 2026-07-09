// info 模型参数能力感知处理
// info 同步自 cherry-studio src/main/ai/utils/modelParameters.ts
// info 根据 (assistant, model, provider) 能力感知地解析 temperature / topP / maxOutputTokens
// info 解决：Claude 4.7 拒绝采样参数、Gemini 3 默认采样、reasoning + temperature 互斥、
// info       isMaxTemperatureOneModel 钳位、isTemperatureTopPMutuallyExclusiveModel 互斥、
// info       Claude thinking-token 模型的 maxTokens -= budgetTokens 减法
// info
// info 适配差异：
// info   - cherry-studio 使用完整 Assistant/Model/Provider schema 类型 + DEFAULT_ASSISTANT_SETTINGS
// info   - yuan-platform 使用 Record<string, unknown> + 本地默认值常量
// info   - 被 modelParamsFeature.ts 消费，在 Feature 链中注入正确参数

import type { ModelLike, ProviderLike } from './modelPredicates';
import {
  isAwsBedrockProvider,
  isClaude46SeriesModel,
  isClaude47SeriesModel,
  isClaudeReasoningModel,
  isGemini3Model,
  isMaxTemperatureOneModel,
  isSupportedFlexServiceTier,
  isSupportedThinkingTokenClaudeModel,
  isSupportTemperatureModel,
  isSupportTopPModel,
  isTemperatureTopPMutuallyExclusiveModel,
} from './modelPredicates';
import { getThinkingBudget } from './reasoningBudget';
import { isDisabledReasoningEffort } from './reasoningConstants';

// info 默认超时（ms）— 非 flex service tier 模型使用
const DEFAULT_TIMEOUT = 60 * 1000;

// info 默认 assistant 设置（与 cherry-studio DEFAULT_ASSISTANT_SETTINGS 对齐）
const DEFAULT_ASSISTANT_SETTINGS = {
  enableTemperature: true,
  enableTopP: false,
  enableMaxTokens: false,
  temperature: 0.7,
  topP: 0.95,
  maxTokens: 4096,
};

// info 助手设置的最小契约
export interface AssistantSettings {
  enableTemperature?: boolean;
  enableTopP?: boolean;
  enableMaxTokens?: boolean;
  temperature?: number;
  topP?: number;
  maxTokens?: number;
  reasoning_effort?: string;
  enableWebSearch?: boolean;
}

// info 助手对象的最小契约
export type AssistantLike = { settings?: AssistantSettings } & Record<string, unknown>;

// info AI SDK 标准参数键
export type AiSdkParam = 'topK' | 'topP' | 'temperature' | 'maxTokens' | 'reasoningEffort';

// info 获取 temperature — 能力感知解析
// info 返回 undefined 表示不设置 temperature（使用 provider 默认）
export function getTemperature(assistant: AssistantLike | undefined, model: ModelLike): number | undefined {
  const settings = assistant?.settings ?? {};

  // info Gemini 3.x 使用默认采样设置，禁用 temperature
  if (isGemini3Model(model)) {
    return undefined;
  }

  // info 用户未启用 temperature 则不设置
  const enableTemperature = settings.enableTemperature ?? DEFAULT_ASSISTANT_SETTINGS.enableTemperature;
  if (!enableTemperature) return undefined;

  // info Claude 4.7 拒绝采样参数
  if (isClaude47SeriesModel(model)) {
    return undefined;
  }

  // info Claude reasoning 模型 + 非 default/none effort → 禁用 temperature
  if (
    isClaudeReasoningModel(model) &&
    !isDisabledReasoningEffort(settings.reasoning_effort)
  ) {
    return undefined;
  }

  // info 模型不支持 temperature
  if (!isSupportTemperatureModel(model)) {
    return undefined;
  }

  let temperature = settings.temperature ?? DEFAULT_ASSISTANT_SETTINGS.temperature;

  // info temperature 上限为 1 的模型钳位
  if (isMaxTemperatureOneModel(model) && temperature > 1) {
    temperature = 1;
  }

  // info temperature/topP 互斥模型 + 两者都启用时保留 temperature（记录日志但不阻断）
  // info topP 侧会据此禁用 topP

  return temperature;
}

// info 获取 topP — 能力感知解析
// info 返回 undefined 表示不设置 topP
// info temperature 与 topP 互斥时，temperature 优先
export function getTopP(assistant: AssistantLike | undefined, model: ModelLike): number | undefined {
  const settings = assistant?.settings ?? {};

  // info Gemini 3.x 使用默认采样设置，禁用 topP
  if (isGemini3Model(model)) {
    return undefined;
  }

  // info 用户未启用 topP 则不设置
  const enableTopP = settings.enableTopP ?? DEFAULT_ASSISTANT_SETTINGS.enableTopP;
  if (!enableTopP) return undefined;

  // info Claude 4.7 拒绝采样参数
  if (isClaude47SeriesModel(model)) {
    return undefined;
  }

  // info 模型不支持 topP
  if (!isSupportTopPModel(model)) {
    return undefined;
  }

  // info temperature/topP 互斥模型 + temperature 已启用 → 禁用 topP
  if (isTemperatureTopPMutuallyExclusiveModel(model) && settings.enableTemperature) {
    return undefined;
  }

  let topP = settings.topP ?? DEFAULT_ASSISTANT_SETTINGS.topP;

  // info Claude reasoning 模型 + 非 default/none effort → topP 钳位到 [0.95, 1]
  if (
    isClaudeReasoningModel(model) &&
    !isDisabledReasoningEffort(settings.reasoning_effort)
  ) {
    const clampedTopP = Math.max(0.95, Math.min(topP, 1));
    topP = clampedTopP;
  }

  return topP;
}

// info 过滤标准参数 — 移除模型不支持的参数
// info 如 Gemini 3.x / Claude 4.7 移除 topK
export function filterStandardParams(
  standardParams: Partial<Record<AiSdkParam, unknown>>,
  model: ModelLike,
): Partial<Record<AiSdkParam, unknown>> {
  // info Gemini 3.x 移除 topK
  if (isGemini3Model(model) && 'topK' in standardParams) {
    const { topK: _topK, ...rest } = standardParams;
    return rest;
  }

  // info Claude 4.7 移除 topK
  if (isClaude47SeriesModel(model) && 'topK' in standardParams) {
    const { topK: _topK, ...rest } = standardParams;
    return rest;
  }

  return standardParams;
}

// info 获取超时 — flex service tier 使用更长超时
export function getTimeout(model: ModelLike): number {
  if (isSupportedFlexServiceTier(model)) return 15 * 1000 * 60;
  return DEFAULT_TIMEOUT;
}

// info 获取 maxOutputTokens — 含 Claude thinking token budget 减法
// info Claude thinking-token 模型（pre-4.6）AI SDK 会在 maxTokens 之上加 budget，所以需减去
export function getMaxTokens(
  assistant: AssistantLike | undefined,
  model: ModelLike,
  provider: ProviderLike | undefined,
): number | undefined {
  const settings = assistant?.settings ?? {};
  const enableMaxTokens = settings.enableMaxTokens ?? DEFAULT_ASSISTANT_SETTINGS.enableMaxTokens;
  let maxTokens = settings.maxTokens ?? DEFAULT_ASSISTANT_SETTINGS.maxTokens;

  if (!enableMaxTokens || maxTokens === undefined) return undefined;

  // info Claude 4.6 adaptive thinking 无 budgetTokens，不减法
  // info Claude 4.7 拒绝采样参数，不减法
  // info 仅 Claude thinking-token 模型（pre-4.6）+ Anthropic-like provider 时减去 budget
  const isAnthropicLike =
    provider?.id === 'anthropic' ||
    provider?.presetProviderId === 'anthropic' ||
    isAwsBedrockProvider(provider);

  if (
    isSupportedThinkingTokenClaudeModel(model) &&
    !isClaude46SeriesModel(model) &&
    !isClaude47SeriesModel(model) &&
    isAnthropicLike
  ) {
    const reasoningEffort = settings.reasoning_effort;
    const budget = getThinkingBudget(maxTokens, reasoningEffort, String(model.id ?? ''));
    if (budget) maxTokens -= budget;
  }

  return maxTokens;
}
