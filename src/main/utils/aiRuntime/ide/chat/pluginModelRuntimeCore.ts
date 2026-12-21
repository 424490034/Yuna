/**
 * pluginModelRuntimeCore — 插件模型会话运行时能力解析纯核心。
 *
 * 插件模型条目（`plm-<provider>:<modelId>`）不落本地 models.entries，
 * 其视觉/思考/上下文开关仍由模型选择器写入 models.*ByModelId（按条目 id 键控）。
 * 本模块把用户显式开关、插件精确模型元数据与宿主推断合并为运行时配置，
 * 使插件模型与内置模型在「多模态」「更大上下文」配置上保持同一口径。
 */
import type { ModelCapabilities } from '../../core/types';
import { buildIdeModelCapabilities } from './ideModelCapabilitiesCore';
import { resolveIdeContextWindowTokens } from './modelContextWindowCore';
import { isIdeModelMultimodalEnabled } from './modelMultimodalCore';
import { coerceIdeThinkingLevel, type IdeThinkingLevel } from './thinkingProviderOptionsCore';

/** 插件模型设置快照窄面（按条目 id 键控的 per-model 开关） */
export interface PluginModelRuntimeSnapshot {
  models?: {
    thinkingByModelId?: Record<string, unknown>;
    maxContextByModelId?: Record<string, unknown>;
    multimodalByModelId?: Record<string, unknown>;
  };
}

/** 插件模型运行态元数据（来自官方精确模型解析缓存） */
export interface PluginModelRuntimeMeta {
  inputModalities?: readonly string[];
  contextWindowTokens?: number;
  maxOutputTokens?: number;
  reasoningSupported?: boolean;
}

/** 插件模型运行时解析结果 */
export interface PluginModelRuntimeOverrides {
  /** 思考档位（设置档显式值优先，未配置回退缺省 auto） */
  thinkingLevel: IdeThinkingLevel;
  /** 上下文窗口（用户开启更大上下文或模型元数据给出时存在） */
  contextWindowTokens?: number;
  /** 输出上限（模型元数据给出时存在） */
  maxOutputTokens?: number;
  /** 运行时能力对象（视觉/推理/工具/上下文窗口统一口径） */
  capabilities: ModelCapabilities;
}

/**
 * 解析插件模型的会话运行时能力与开关覆盖
 *
 * 视觉判定：用户显式布尔开关优先；未显式配置时依次取插件模型元数据
 * inputModalities 是否含 image、宿主既有模型名视觉缺省规则。
 * 上下文窗口：插件元数据基础窗口叠加「更大上下文」开关（开启扩至 1M）。
 *
 * @param input 条目 id、插件模型 id、设置快照与插件元数据
 * @returns 运行时覆盖（思考档位、上下文窗口、输出上限与能力对象）
 */
export function resolvePluginModelRuntimeOverrides(input: {
  entryId: string;
  modelId: string;
  snapshot?: PluginModelRuntimeSnapshot;
  meta?: PluginModelRuntimeMeta;
}): PluginModelRuntimeOverrides {
  const { entryId, modelId, snapshot, meta } = input;
  const rawMultimodal = snapshot?.models?.multimodalByModelId?.[entryId];
  const metaSupportsVision = meta?.inputModalities?.includes('image') === true;
  const supportsVision =
    typeof rawMultimodal === 'boolean'
      ? rawMultimodal
      : metaSupportsVision || isIdeModelMultimodalEnabled(entryId, snapshot);
  const baseContextWindow =
    typeof meta?.contextWindowTokens === 'number' &&
    Number.isFinite(meta.contextWindowTokens) &&
    meta.contextWindowTokens > 0
      ? Math.floor(meta.contextWindowTokens)
      : undefined;
  const contextWindowTokens = resolveIdeContextWindowTokens(
    {
      id: entryId,
      ...(baseContextWindow !== undefined ? { contextWindowTokens: baseContextWindow } : {}),
    },
    snapshot,
  );
  const inferred = buildIdeModelCapabilities({
    modelId,
    vendorId: 'custom',
    apiProtocol: 'openai-completions',
    ...(supportsVision ? { visionOverride: { supportsVision: true } } : {}),
    ...(contextWindowTokens !== undefined ? { contextWindowTokens } : {}),
  });
  const maxOutputTokens =
    typeof meta?.maxOutputTokens === 'number' &&
    Number.isFinite(meta.maxOutputTokens) &&
    meta.maxOutputTokens > 0
      ? Math.floor(meta.maxOutputTokens)
      : undefined;
  const capabilities: ModelCapabilities = {
    ...inferred,
    supportsTools: true,
    supportsReasoning: meta?.reasoningSupported ?? inferred.supportsReasoning,
    supportsVision,
    ...(maxOutputTokens !== undefined ? { maxOutputTokens } : {}),
  };
  return {
    thinkingLevel: coerceIdeThinkingLevel(snapshot?.models?.thinkingByModelId?.[entryId]),
    ...(contextWindowTokens !== undefined ? { contextWindowTokens } : {}),
    ...(maxOutputTokens !== undefined ? { maxOutputTokens } : {}),
    capabilities,
  };
}
