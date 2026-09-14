/**
 * thinkingProviderOptionsCore — IDE 对话 thinking 档位 → 请求级 providerOptions 纯函数。
 *
 * 渲染层模型选择器为每个模型条目维护思考档位（models.thinkingByModelId：
 * 'off' | 'low' | 'medium' | 'high' | 'max'），本模块将其映射为 AI SDK
 * streamText 的请求级 providerOptions：
 *  - anthropic-messages → providerOptions.anthropic.thinking（type / budgetTokens）
 *  - google-gemini      → providerOptions.google.thinkingConfig（thinkingBudget / includeThoughts）
 *  - openai-completions / openai-responses → providerOptions.openai.reasoningEffort
 *    （native 模型在 doGenerate/doStream 读取请求级 reasoningEffort，兜底 config 配置）
 * 预算计算复用 core 层 getThinkingBudget（EFFORT_RATIO 档位比例 + findTokenLimit 模型预算表）。
 */

import type { ProviderOptions } from '@ai-sdk/provider-utils';
import {
  isClaude46SeriesModel,
  isClaude47SeriesModel,
} from '../../core/modelPredicates';
import { getThinkingBudget } from '../../core/reasoningBudget';
import { EFFORT_RATIO } from '../../core/reasoningConstants';

/** IDE 渲染层思考档位（与渲染层 ThinkingLevel 对齐） */
export type IdeThinkingLevel = 'off' | 'low' | 'medium' | 'high' | 'max';

/** 全部合法档位（读取设置时收窄用） */
const IDE_THINKING_LEVELS: IdeThinkingLevel[] = [
  'off',
  'low',
  'medium',
  'high',
  'max',
];

/** 思考档位缺省值（对齐 Async resolveThinkingLevelForSelection：未选择/无记录回退 medium） */
export const IDE_THINKING_DEFAULT_LEVEL: IdeThinkingLevel = 'medium';

/** 档位 → 核心推理力度词表（budget 比例计算用；max 对齐 EFFORT_RATIO.xhigh=0.9 最高档） */
const LEVEL_TO_EFFORT: Record<Exclude<IdeThinkingLevel, 'off'>, string> = {
  low: 'low',
  medium: 'medium',
  high: 'high',
  max: 'xhigh',
};

/** 档位 → OpenAI reasoning_effort 词表（o-series 不支持 xhigh，max 保守映射 high） */
const LEVEL_TO_OPENAI_EFFORT: Record<Exclude<IdeThinkingLevel, 'off'>, string> =
  {
    low: 'low',
    medium: 'medium',
    high: 'high',
    max: 'high',
  };

/** 收窄未知值为合法档位（未配置/非法值回退缺省 medium，对齐 Async resolveThinkingLevelForSelection） */
export function coerceIdeThinkingLevel(value: unknown): IdeThinkingLevel {
  // info minimal 别名折为 low（对齐 Async normalizeThinkingLevel）
  if (value === 'minimal') {
    return 'low';
  }
  return IDE_THINKING_LEVELS.includes(value as IdeThinkingLevel)
    ? (value as IdeThinkingLevel)
    : IDE_THINKING_DEFAULT_LEVEL;
}

/**
 * OpenAI 推理模型温度强制判定（对齐 Async thinkingLevel openAICompatibleEffectiveTemperature）：
 * gpt-5/o1/o3/o4 系列 API 仅接受 temperature=1，非 1 值官方端点 400
 */
export function isReasoningModelFixedTemperature(modelId: string): boolean {
  const id = modelId.toLowerCase();
  return /gpt-5|o1|o3|o4/.test(id);
}

/**
 * 构造请求级 thinking providerOptions
 * @param level 思考档位（off 返回 undefined = 不注入，保持既有默认行为）
 * @param apiProtocol API 协议（决定 provider 键与参数形态）
 * @param modelId 模型请求名（预算表命中与 Claude 4.6+ 判定用）
 * @param maxOutputTokens 输出上限（budget 计算上限；undefined 时仅按档位比例）
 */
export function buildIdeThinkingProviderOptions(
  level: IdeThinkingLevel,
  apiProtocol:
    | 'openai-completions'
    | 'openai-responses'
    | 'anthropic-messages'
    | 'google-gemini',
  modelId: string,
  maxOutputTokens: number | undefined,
): ProviderOptions | undefined {
  // info 关闭档不注入 thinking（Anthropic/Gemini API 默认不开启，行为与历史一致）
  if (level === 'off') {
    return undefined;
  }
  if (apiProtocol === 'anthropic-messages') {
    // info Claude 4.6/4.7 adaptive thinking 拒绝 budgetTokens，但所装 @ai-sdk/anthropic 在
    // info thinking.enabled 且 budget 为空时会强制注入 budget_tokens:1024（SDK dist 3610-3621），
    // info 「省略字段」语义无法经 SDK 产出——保守起见 4.6/4.7 暂不注入 thinking（等效 off），
    // info 待 SDK 支持 adaptive 形状或切换 native 直连后恢复
    if (
      isClaude46SeriesModel({ id: modelId }) ||
      isClaude47SeriesModel({ id: modelId })
    ) {
      return undefined;
    }
    // info 其余 Claude：按档位比例计算 budgetTokens（未知模型走 FALLBACK_TOKEN_LIMIT 兜底）
    const budget = getThinkingBudget(
      maxOutputTokens,
      LEVEL_TO_EFFORT[level],
      modelId,
      EFFORT_RATIO,
      { fallbackOnUnknown: true },
    );
    return {
      anthropic: {
        thinking: {
          type: 'enabled',
          ...(budget !== undefined ? { budgetTokens: budget } : {}),
        },
      },
    };
  }
  if (apiProtocol === 'google-gemini') {
    const budget = getThinkingBudget(
      maxOutputTokens,
      LEVEL_TO_EFFORT[level],
      modelId,
      EFFORT_RATIO,
      { fallbackOnUnknown: true },
    );
    return {
      google: {
        // info includeThoughts 让思考增量以 reasoning-delta 流出（适配器已映射 think 事件）
        thinkingConfig: {
          ...(budget !== undefined ? { thinkingBudget: budget } : {}),
          includeThoughts: true,
        },
      },
    };
  }
  // info OpenAI 兼容/Responses：native 模型从 providerOptions.openai.reasoningEffort 读取请求级力度
  return { openai: { reasoningEffort: LEVEL_TO_OPENAI_EFFORT[level] } };
}

/**
 * Anthropic 开启思考时的请求参数联动约束（对齐 Async anthropicEffectiveTemperature/MaxTokens）：
 * 温度强制 1（thinking 与采样温度互斥，非 1 值官方 API 400）、输出上限须大于 budget_tokens
 * @returns 条件不满足（off / Claude 4.6/4.7 不注入 thinking）返回 undefined，调用方保持原参数
 */
export function resolveAnthropicThinkingConstraints(
  level: IdeThinkingLevel,
  modelId: string,
  maxOutputTokens: number | undefined,
): { temperature: 1; maxOutputTokens?: number } | undefined {
  if (level === 'off') {
    return undefined;
  }
  // info 4.6/4.7 不注入 thinking（见 buildIdeThinkingProviderOptions），无需联动
  if (
    isClaude46SeriesModel({ id: modelId }) ||
    isClaude47SeriesModel({ id: modelId })
  ) {
    return undefined;
  }
  const budget = getThinkingBudget(
    maxOutputTokens,
    LEVEL_TO_EFFORT[level],
    modelId,
    EFFORT_RATIO,
    { fallbackOnUnknown: true },
  );
  // info budget 未知时仅强制温度；输出上限按 Async anthropicMaxTokensWithThinking 公式：
  // 基线 min(64k, max(budget+16384, 24576))，与用户上限取小，仍 ≤ budget 时抬到 min(64k, budget+1024) 保 API 合法
  if (budget === undefined) {
    return { temperature: 1 };
  }
  const baseMax = Math.min(64_000, Math.max(budget + 16_384, 24_576));
  const effectiveMax =
    maxOutputTokens !== undefined && maxOutputTokens > 0
      ? Math.min(baseMax, maxOutputTokens)
      : baseMax;
  return {
    temperature: 1,
    maxOutputTokens:
      effectiveMax <= budget ? Math.min(64_000, budget + 1024) : effectiveMax,
  };
}

/** thinking 请求参数汇总（providerOptions + Anthropic 联动约束；供团队/子代理调用点复用） */
export interface IdeThinkingApply {
  /** thinking providerOptions（off/4.6/4.7 时缺省） */
  providerOptions?: ProviderOptions;
  /** Anthropic 开启思考时的强制温度（=1） */
  temperature?: 1;
  /** Anthropic 开启思考时的抬升后输出上限（> budget） */
  maxOutputTokens?: number;
}

/**
 * 构造 thinking 请求参数汇总：providerOptions 与温度/输出上限联动一次产出，
 * 避免团队/子代理等调用点遗漏 Anthropic 联动（官方 API 校验 temperature=1 且 budget < max_tokens）
 */
export function buildIdeThinkingApply(
  level: IdeThinkingLevel,
  apiProtocol:
    | 'openai-completions'
    | 'openai-responses'
    | 'anthropic-messages'
    | 'google-gemini',
  modelId: string,
  maxOutputTokens: number | undefined,
): IdeThinkingApply {
  const constraints =
    apiProtocol === 'anthropic-messages'
      ? resolveAnthropicThinkingConstraints(level, modelId, maxOutputTokens)
      : undefined;
  // info budget 以抬升后的有效输出上限计算，与最终请求参数一致
  const options = buildIdeThinkingProviderOptions(
    level,
    apiProtocol,
    modelId,
    constraints?.maxOutputTokens ?? maxOutputTokens,
  );
  return {
    ...(options ? { providerOptions: options } : {}),
    ...(constraints?.temperature !== undefined
      ? { temperature: constraints.temperature }
      : {}),
    ...(constraints?.maxOutputTokens !== undefined
      ? { maxOutputTokens: constraints.maxOutputTokens }
      : {}),
  };
}
