/**
 * modelPromptAssembly — 每模型提示模板与委派档位的装配规划核（无 IO）。
 *
 * 把配置匹配、模板文本解析与缓存指纹组合为一次解析结果：
 * - 模板未命中 / key 缺失 / 文本为空 / 显式默认覆盖 → 回退默认提示；
 * - 委派未命中 → delegation 为 null，由装配点沿用全局档位；
 * - 指纹只反映实际生效规则，默认模型与无关配置变更不改变缓存前缀。
 */

import {
  buildModelPromptFingerprint,
  isModelDelegationTier,
  matchLongestModelPattern,
  resolveModelPromptTemplate,
  type ModelDelegationTier,
  type ModelPromptSettings,
  type ResolvedModelPromptTemplate,
} from './modelPromptCore';

/** 命中的模型委派规则 */
export interface ModelDelegationRuleMatch {
  /** 命中的模型模式 */
  pattern: string;
  /** 生效档位 */
  tier: ModelDelegationTier;
}

/** 一次模型提示装配解析结果 */
export interface ResolvedModelPromptPlan {
  /** 提示模板解析结果（回退时 text 为默认提示） */
  template: ResolvedModelPromptTemplate;
  /** 命中的模型委派规则；null 表示沿用全局档位 */
  delegation: ModelDelegationRuleMatch | null;
  /** 缓存指纹（未命中任何规则时恒定） */
  fingerprint: string;
}

/** 模型提示装配解析入参 */
export interface ResolveModelPromptPlanInput {
  /** 每模型配置切片 */
  settings: ModelPromptSettings;
  /** 当前模型串（通常为 provider/modelId） */
  model?: string;
  /** 默认提示文本（已含显式覆盖） */
  defaultText: string;
  /** 提示词目录解析器；返回 null 表示模板 key 缺失 */
  resolveText: (key: string) => string | null;
  /** 默认提示存在显式覆盖时禁用模型模板（优先级更低） */
  explicitDefaultOverride?: boolean;
}

/**
 * 解析当前模型的提示模板与委派档位。
 * @param input 配置、模型串、默认文本与解析器
 * @returns 模板结果、委派命中与缓存指纹
 */
export function resolveModelPromptPlan(input: ResolveModelPromptPlanInput): ResolvedModelPromptPlan {
  // info 模板解析：模型命中且文本可用才覆盖默认；显式默认覆盖优先
  const template = resolveModelPromptTemplate({
    templates: input.settings.templates,
    model: input.model,
    defaultText: input.defaultText,
    resolveText: input.resolveText,
    explicitDefaultOverride: input.explicitDefaultOverride,
  });
  // info 委派匹配：只返回命中的模型规则，未命中由调用方沿用全局档位
  const rawMatch = input.settings.tiers
    ? matchLongestModelPattern(input.settings.tiers, input.model)
    : null;
  const delegation =
    rawMatch && isModelDelegationTier(rawMatch.value)
      ? { pattern: rawMatch.pattern, tier: rawMatch.value }
      : null;
  // info 指纹只记录实际生效规则：默认模型与无关模型配置变更不改变缓存前缀
  const fingerprint = buildModelPromptFingerprint({
    templatePattern: template.source === 'model-template' ? template.pattern : null,
    templateKey: template.source === 'model-template' ? template.key : null,
    delegationPattern: delegation?.pattern ?? null,
    delegationTier: delegation?.tier ?? null,
  });
  return { template, delegation, fingerprint };
}
