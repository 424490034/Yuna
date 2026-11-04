import type { AIAssistantRuntimeConfig } from '../core/types';
import type {
  AiRuntimeProviderCompatContext,
  ProviderCompatFamily,
  ProviderCompatHooks,
  ProviderPrepareExtraParamsContext,
} from './providerCompatTypes';
import { buildProviderStreamCompatFamilyHooks } from './providerStreamCompat';

// info 将字符串安全归一化为小写，避免 provider 判定受大小写影响
function normalizeLowercase(value: string | undefined): string {
  return value?.trim().toLowerCase() ?? '';
}

// info 判断当前请求是否携带工具列表
function hasTools(body: Record<string, unknown>): boolean {
  return Array.isArray(body.tools) && body.tools.length > 0;
}

// info 仅 GLM-5.2/5.3 推理档需要 tool_stream；flash/air 等非推理档不发，避免网关缓冲工具调用
function isZaiToolStreamModel(modelId: string): boolean {
  const id = normalizeLowercase(modelId);
  if (!id.includes('glm')) {
    return false;
  }
  if (id.includes('flash') || id.includes('air') || id.includes('turbo')) {
    return false;
  }
  return id.includes('glm-5.2') || id.includes('glm-5.3');
}

// info ZAI/智谱推理档在 tools + stream 场景下需要开启 tool_stream
function prepareZaiExtraParams(
  ctx: ProviderPrepareExtraParamsContext,
): Record<string, unknown> | undefined {
  if (!ctx.stream || !hasTools(ctx.body) || ctx.body.tool_stream !== undefined) {
    return undefined;
  }
  if (!isZaiToolStreamModel(ctx.compatContext.modelId)) {
    return undefined;
  }

  return {
    tool_stream: true,
  };
}

// info family 级默认 hooks 注册表
const familyHooksRegistry: Record<ProviderCompatFamily, ProviderCompatHooks> = {
  anthropic: {},
  deepseek: {
    ...buildProviderStreamCompatFamilyHooks('deepseek'),
  },
  gemini: {
    ...buildProviderStreamCompatFamilyHooks('gemini'),
  },
  openai: {
    ...buildProviderStreamCompatFamilyHooks('openai'),
  },
  zai: {
    ...buildProviderStreamCompatFamilyHooks('zai'),
    prepareExtraParams: prepareZaiExtraParams,
  },
  unknown: {},
};

// info provider 级 hooks 注册表，优先级高于 family
const providerHooksRegistry: Record<string, ProviderCompatHooks> = {
  zai: {
    ...buildProviderStreamCompatFamilyHooks('zai'),
    prepareExtraParams: prepareZaiExtraParams,
  },
  zhipu: {
    ...buildProviderStreamCompatFamilyHooks('zai'),
    prepareExtraParams: prepareZaiExtraParams,
  },
};

// info 根据运行时配置解析 provider 兼容族
export function resolveProviderCompatFamily(
  config: Pick<
    AIAssistantRuntimeConfig,
    'apiProtocol' | 'baseUrl' | 'modelId' | 'vendorId'
  >,
): ProviderCompatFamily {
  const vendorId = normalizeLowercase(config.vendorId);
  const modelId = normalizeLowercase(config.modelId);
  const apiProtocol = normalizeLowercase(config.apiProtocol);
  const baseUrl = normalizeLowercase(config.baseUrl);

  if (vendorId === 'zai' || vendorId === 'zhipu' || modelId.startsWith('glm')) {
    return 'zai';
  }

  if (vendorId === 'deepseek' || modelId.startsWith('deepseek')) {
    return 'deepseek';
  }

  if (
    vendorId === 'gemini' ||
    vendorId === 'google' ||
    apiProtocol === 'google-gemini' ||
    modelId.startsWith('gemini')
  ) {
    return 'gemini';
  }

  if (apiProtocol === 'anthropic-messages' || vendorId === 'anthropic') {
    return 'anthropic';
  }

  if (
    vendorId === 'openai' ||
    apiProtocol === 'openai-completions' ||
    apiProtocol === 'openai-responses' ||
    baseUrl.includes('openai.com')
  ) {
    return 'openai';
  }

  return 'unknown';
}

// info 从运行时配置创建 compat 上下文，供工具和 provider 链路复用
export function createProviderCompatContext(
  config: AIAssistantRuntimeConfig,
): AiRuntimeProviderCompatContext {
  return {
    providerKey: config.providerKey,
    vendorId: config.vendorId,
    modelId: config.modelId,
    apiProtocol: config.apiProtocol,
    baseUrl: config.baseUrl,
    family: resolveProviderCompatFamily(config),
  };
}

// info 根据 compat 上下文解析实际应使用的 hooks
export function resolveProviderCompatHooks(
  compatContext: AiRuntimeProviderCompatContext,
): ProviderCompatHooks {
  const providerHooks = providerHooksRegistry[normalizeLowercase(compatContext.vendorId)];
  if (providerHooks) {
    return providerHooks;
  }

  return familyHooksRegistry[compatContext.family] ?? familyHooksRegistry.unknown;
}
