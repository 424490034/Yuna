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
  isGemini3Model,
} from '../../core/modelPredicates';
import { getThinkingBudget } from '../../core/reasoningBudget';
import { EFFORT_RATIO } from '../../core/reasoningConstants';
// info 推理模型固定温度判定单一权威（与请求组装层同口径，避免多处正则分叉漂移）
import { isReasoningModelFixedTemperature } from '../../core/nativeRequestBody';

/** IDE 渲染层思考档位（与渲染层 ThinkingLevel 一致；auto = 主模型分类器自适应档） */
export type IdeThinkingLevel = 'auto' | 'off' | 'low' | 'medium' | 'high' | 'max';

/** 全部合法档位（读取设置时收窄用） */
const IDE_THINKING_LEVELS: IdeThinkingLevel[] = [
  'auto',
  'off',
  'low',
  'medium',
  'high',
  'max',
];

/** 思考档位缺省值（未配置/无记录默认 auto：主模型分类器按请求难度自适应——简单问题不浪费推理 token，
 * 复杂问题自动升档；分类失败回退 high 保持既有强度兜底） */
export const IDE_THINKING_DEFAULT_LEVEL: IdeThinkingLevel = 'auto';

/** 档位 → 核心推理力度词表（budget 比例计算用；max 取 EFFORT_RATIO.xhigh=0.9 最高档；auto 须由调用方先解析） */
const LEVEL_TO_EFFORT: Record<Exclude<IdeThinkingLevel, 'off' | 'auto'>, string> = {
  low: 'low',
  medium: 'medium',
  high: 'high',
  max: 'xhigh',
};

/** 档位 → OpenAI reasoning_effort 词表（o-series 不支持 xhigh，max 保守映射 high） */
const LEVEL_TO_OPENAI_EFFORT: Record<
  Exclude<IdeThinkingLevel, 'off' | 'auto'>,
  string
> = {
  low: 'low',
  medium: 'medium',
  high: 'high',
  max: 'high',
};

/** 档位 → Gemini 3 thinkingLevel 词表（SDK 仅接受 minimal/low/medium/high，max 收口 high） */
const LEVEL_TO_GEMINI_LEVEL: Record<
  Exclude<IdeThinkingLevel, 'off' | 'auto'>,
  'low' | 'medium' | 'high'
> = {
  low: 'low',
  medium: 'medium',
  high: 'high',
  max: 'high',
};

/** 收窄未知值为合法档位（未配置/非法值回退缺省 auto：分类器自适应，分类失败再兜底 high） */
export function coerceIdeThinkingLevel(value: unknown): IdeThinkingLevel {
  if (value === 'minimal') {
    return 'low';
  }
  return IDE_THINKING_LEVELS.includes(value as IdeThinkingLevel)
    ? (value as IdeThinkingLevel)
    : IDE_THINKING_DEFAULT_LEVEL;
}

// info OpenAI 推理模型温度强制判定改为复用 core 层单一权威实现（上方 import），
// info 覆盖 o 系/GPT-5/GPT-6 系代际并带词边界（此处原独立正则缺 gpt-6 且子串匹配有误命中风险）
// info re-export 维持既有消费方（ideChatService / 子代理）导入路径不变
export { isReasoningModelFixedTemperature };

/** thinking 预算降级用的窗口空间信息（contextWindow 与估算 prompt tokens 齐备时启用降级） */
export type IdeThinkingWindowInfo = {
  contextWindow: number;
  estimatedPromptTokens: number;
};

/** thinking budget 压档下限（空间枯竭临界值；低于该值直接关闭 thinking） */
const THINKING_BUDGET_FLOOR = 1024;

/**
 * 构造请求级 thinking providerOptions
 * @param level 思考档位（off 返回 undefined = 不注入，保持既有默认行为）
 * @param apiProtocol API 协议（决定 provider 键与参数形态）
 * @param modelId 模型请求名（预算表命中与 Claude 4.6+ 判定用）
 * @param maxOutputTokens 输出上限（budget 计算上限；undefined 时仅按档位比例）
 * @param windowInfo 窗口空间信息（齐备时启用降级：budget 超剩余空间压档，space<1024 关闭；缺省行为不变）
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
  windowInfo?: IdeThinkingWindowInfo,
): ProviderOptions | undefined {
  // info auto 档须由调用方先经分类器解析为具体档位（主对话轮已解析）；
  // info 未解析直入（如子代理继承路径）防御性兜底 high，保证本层永不产出非法档位
  if (level === 'auto') {
    level = 'high';
  }
  // info 关闭档不注入 thinking（Anthropic/Gemini API 默认不开启，行为与历史一致）
  if (level === 'off') {
    return undefined;
  }
  // info 窗口空间感知降级（阶梯前置：任意协议生效）：
  // space = 窗口 − 估算 prompt − maxOutput；space < 1024 直接关闭；budget 超空间压至 max(1024, space)
  let budgetCap: number | undefined;
  if (windowInfo && windowInfo.contextWindow > 0) {
    const space =
      windowInfo.contextWindow -
      Math.max(0, windowInfo.estimatedPromptTokens) -
      Math.max(0, maxOutputTokens ?? 0);
    if (space < THINKING_BUDGET_FLOOR) {
      return undefined;
    }
    budgetCap = Math.floor(space);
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
    // info 空间压档：budget 超剩余空间时钳到 max(1024, space)（budgetCap 已保证 ≥1024）
    const clampedBudget =
      budget !== undefined && budgetCap !== undefined
        ? Math.max(THINKING_BUDGET_FLOOR, Math.min(budget, budgetCap))
        : budget;
    return {
      anthropic: {
        thinking: {
          type: 'enabled',
          ...(clampedBudget !== undefined ? { budgetTokens: clampedBudget } : {}),
        },
      },
    };
  }
  if (apiProtocol === 'google-gemini') {
    // info Gemini 3 系按 thinkingLevel 档位控制（旧模型仍走 thinkingBudget 预算）
    if (isGemini3Model(modelId)) {
      return {
        google: {
          thinkingConfig: {
            thinkingLevel: LEVEL_TO_GEMINI_LEVEL[level],
            includeThoughts: true,
          },
        },
      };
    }
    const budget = getThinkingBudget(
      maxOutputTokens,
      LEVEL_TO_EFFORT[level],
      modelId,
      EFFORT_RATIO,
      { fallbackOnUnknown: true },
    );
    // info 空间压档（与 Anthropic 同阶梯）
    const clampedBudget =
      budget !== undefined && budgetCap !== undefined
        ? Math.max(THINKING_BUDGET_FLOOR, Math.min(budget, budgetCap))
        : budget;
    return {
      google: {
        // info includeThoughts 让思考增量以 reasoning-delta 流出（适配器已映射 think 事件）
        thinkingConfig: {
          ...(clampedBudget !== undefined ? { thinkingBudget: clampedBudget } : {}),
          includeThoughts: true,
        },
      },
    };
  }
  // info OpenAI 兼容/Responses：native 模型从 providerOptions.openai.reasoningEffort 读取请求级力度
  return { openai: { reasoningEffort: LEVEL_TO_OPENAI_EFFORT[level] } };
}

/**
 * Anthropic 开启思考时的请求参数联动约束（anthropicEffectiveTemperature/MaxTokens）：
 * 温度强制 1（thinking 与采样温度互斥，非 1 值官方 API 400）、输出上限须大于 budget_tokens
 * @returns 条件不满足（off / Claude 4.6/4.7 不注入 thinking）返回 undefined，调用方保持原参数
 */
export function resolveAnthropicThinkingConstraints(
  level: IdeThinkingLevel,
  modelId: string,
  maxOutputTokens: number | undefined,
): { temperature: 1; maxOutputTokens?: number } | undefined {
  // info auto 档防御性兜底 high（与 buildIdeThinkingProviderOptions 同语义，auto 须调用方先解析）
  if (level === 'auto') {
    level = 'high';
  }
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
  // info budget 未知时仅强制温度；输出上限按 anthropicMaxTokensWithThinking 公式：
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
