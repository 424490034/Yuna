import { AIControlModel } from '../../nodeServer/store/ai/control';
import {
  resolveZhipuBaseUrl,
  resolveZhipuEndpointByCodingPlan,
  ZHIPU_DEFAULT_MODEL_ID,
} from './modelProviders';

// info 模型提供方类型
export type ModelProvider = 'openai' | 'zhipu';

// info 运行时配置结果
export type RuntimeConfig = {
  apiKey: string;
  aiUrl: string;
  modelId?: string;
  piProvider?: string;
};

// info 解析运行时配置的参数
export type ResolveRuntimeConfigParams = {
  // info AI助手专用配置
  aiHelperApiKey?: string;
  aiHelperUrl?: string;
  // info 模型提供方配置
  modelProvider?: ModelProvider;
  zhipuEndpoint?: string;
  zhipuModelId?: string;
  // info 智普包月套餐开关
  zhipuCodingPlan?: boolean;
  // info 通用配置（兜底）
  apiKey?: string;
  aiUrl?: string;
  modelId?: string;
  piProvider?: string;
};

// info 判断是否存在 AI 助手专用配置
function hasAiHelperConfig(params: ResolveRuntimeConfigParams): boolean {
  const hasApiKey = Boolean(params.aiHelperApiKey?.trim());
  const hasUrl = Boolean(params.aiHelperUrl?.trim());
  return hasApiKey && hasUrl;
}

// info 判断当前是否属于智普模型
// info 条件：存在 AI 助手专用配置且 modelProvider 为 'zhipu'
export function isZhipuModel(params: ResolveRuntimeConfigParams): boolean {
  if (!hasAiHelperConfig(params)) {
    return false;
  }

  return params.modelProvider?.trim() === 'zhipu';
}

// info 判断当前启用了智普模型
export function isZhipuModelConfig(): boolean {
  const config = AIControlModel.query();
  return isZhipuModel({
    aiHelperApiKey: config.aiHelperApiKey,
    aiHelperUrl: config.aiHelperUrl,
    modelProvider: config.modelProvider,
    zhipuEndpoint: config.zhipuEndpoint,
    zhipuModelId: config.zhipuModelId,
    zhipuCodingPlan: config.zhipuCodingPlan,
    apiKey: config.apiKey,
    aiUrl: config.aiUrl,
    modelId: config.modelId,
    piProvider: config.piProvider,
  });
}

// info 解析智普模型提供方配置
function resolveZhipuConfig(params: ResolveRuntimeConfigParams): RuntimeConfig {
  const apiKey = params.aiHelperApiKey?.trim() || params.apiKey || '';

  // info 优先使用 zhipuCodingPlan 开关自动选择端点
  // 如果 zhipuCodingPlan 有值，则根据开关自动选择端点
  // 否则使用 zhipuEndpoint 或默认端点
  let aiUrl: string;
  if (params.zhipuCodingPlan !== undefined) {
    const endpoint = resolveZhipuEndpointByCodingPlan(params.zhipuCodingPlan);
    aiUrl = resolveZhipuBaseUrl(endpoint);
  } else if (params.zhipuEndpoint) {
    aiUrl = resolveZhipuBaseUrl(params.zhipuEndpoint);
  } else {
    aiUrl = resolveZhipuBaseUrl();
  }

  const modelId = params.zhipuModelId?.trim() || ZHIPU_DEFAULT_MODEL_ID;
  // info SDK 需要的 provider 是 'zai'，不是 'zhipu'
  const piProvider = 'zai';

  return {
    apiKey,
    aiUrl,
    modelId,
    piProvider,
  };
}

// info 解析 OpenAI 兼容模型提供方配置
function resolveOpenaiConfig(
  params: ResolveRuntimeConfigParams,
): RuntimeConfig {
  const apiKey = params.aiHelperApiKey?.trim() || params.apiKey || '';
  const aiUrl = params.aiHelperUrl?.trim() || params.aiUrl || '';
  const modelId = params.modelId?.trim();
  const piProvider = params.piProvider?.trim() || 'openai';

  return {
    apiKey,
    aiUrl,
    modelId,
    piProvider,
  };
}

// info 解析通用配置（兜底）
function resolveFallbackConfig(
  params: ResolveRuntimeConfigParams,
): RuntimeConfig {
  const apiKey = params.apiKey || '';
  const aiUrl = params.aiUrl || '';
  const modelId = params.modelId?.trim();
  const piProvider = params.piProvider?.trim() || 'openai';

  return {
    apiKey,
    aiUrl,
    modelId,
    piProvider,
  };
}

// info 解析运行时配置
// info 优先级：aiHelper专用配置（根据modelProvider） > 通用配置
export function resolveRuntimeConfig(
  params: ResolveRuntimeConfigParams,
): RuntimeConfig {
  // info 检查是否存在 AI 助手专用配置
  if (hasAiHelperConfig(params)) {
    // info 根据 modelProvider 类型选择对应的配置解析方式
    const provider = params.modelProvider?.trim();

    if (provider === 'zhipu') {
      return resolveZhipuConfig(params);
    }

    // info 默认使用 openai 兼容配置
    return resolveOpenaiConfig(params);
  }

  // info 回退到通用配置
  return resolveFallbackConfig(params);
}
