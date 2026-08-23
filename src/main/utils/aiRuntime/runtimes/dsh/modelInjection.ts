// info 将 yuan 的 AIAssistantRuntimeConfig 解析为 dsh composition 的 dsh-llm-pi-ai 路由
// info yuan 拥有模型与 API Key：本模块将 provider/model/端点数据映射为 YAML 路由结构
// info 密钥所有权：原始 API Key 单独返回，绝不写入生成的 YAML；
// info composition 仅携带 apiKeyEnv: YUAN_DSH_API_KEY，真实密钥由驱动通过子进程环境变量注入

import {
  type DshApi,
  hasDshTextInput,
  hasKnownDshContextWindow,
  mapProtocolToDshApi,
} from '../../../../../shared/ai/dshModelCompatibility';
import type { AIAssistantRuntimeConfig } from '../../core/types';

// info dsh-llm-pi-ai 将 maxTokens 作为单次请求输出上限，无更具体上限时使用保守默认值
const DEFAULT_MAX_TOKENS = 8_192;

// info 上下文窗口上限（防止配置异常值撑爆 dsh 路由）
const MAX_CONTEXT_WINDOW = 1_000_000;

// info 所选 Provider 无 dsh api 映射时抛出
export class DshUnsupportedProviderError extends Error {
  readonly providerKey: string;

  constructor(providerKey: string) {
    super(`Provider "${providerKey}" 不被 dsh agent 支持：无兼容的 dsh API 协议`);
    this.name = 'DshUnsupportedProviderError';
    this.providerKey = providerKey;
  }
}

// info 未配置可用 API Key 时抛出
export class DshMissingApiKeyError extends Error {
  readonly providerKey: string;

  constructor(providerKey: string) {
    super(`Provider "${providerKey}" 未配置 dsh agent 所需的 API Key`);
    this.name = 'DshMissingApiKeyError';
    this.providerKey = providerKey;
  }
}

// info 缺少上下文窗口配置时抛出（dsh 无法安全驱动未知窗口的模型）
export class DshMissingContextWindowError extends Error {
  readonly modelId: string;

  constructor(modelId: string) {
    super(`模型 "${modelId}" 未配置上下文窗口，使用 dsh 前请先在模型设置中配置`);
    this.name = 'DshMissingContextWindowError';
    this.modelId = modelId;
  }
}

// info 模型显式声明无文本输入时抛出（DSH rc.7 强制要求）
export class DshUnsupportedModelInputError extends Error {
  readonly modelId: string;

  constructor(modelId: string) {
    super(`模型 "${modelId}" 不被 dsh agent 支持：必须支持文本输入`);
    this.name = 'DshUnsupportedModelInputError';
    this.modelId = modelId;
  }
}

// info dsh 输入模态
export type DshInputModality = 'text' | 'image';

// info 手工声明的 dsh-llm-pi-ai 路由模型条目（上下文窗口必填）
export interface DshModelConfig {
  // info 模型 ID
  id: string;
  // info 模型显示名（可选）
  name?: string;
  // info 上下文窗口（token 数，必填）
  contextWindow: number;
  // info 单次请求输出上限
  maxTokens: number;
  // info 输入模态列表
  input: DshInputModality[];
}

// info dsh Provider 注入数据（连接冻结快照）
export interface DshProviderInjection {
  // info dsh provider 路由键（providers 字典键；Google 使用 pi-ai 目录键）
  providerName: string;
  // info 已解析的传输协议族
  api: DshApi;
  // info 路由 baseURL 字段的端点
  baseUrl: string;
  // info Provider 附加请求头（yuan 配置了额外头时）
  headers?: Record<string, string>;
  // info 真实 API Key — 通过子进程环境变量 YUAN_DSH_API_KEY 注入，绝不写入 YAML
  apiKey: string;
  // info 会话选择的 dsh 模型 ID
  modelId: string;
  // info 路由的单个手工声明模型条目
  modelConfig: DshModelConfig;
}

// info 从运行时配置解析 dsh 传输协议，无法映射时返回 undefined
export function resolveDshInjectionApi(config: AIAssistantRuntimeConfig): DshApi | undefined {
  return mapProtocolToDshApi(config.apiProtocol);
}

// info 从已解析的 yuan 运行时配置构建 dsh Provider 注入
// info 纯映射函数，不包含服务/IO 依赖，可独立单元测试
// info 抛出：DshUnsupportedProviderError / DshMissingApiKeyError / DshMissingContextWindowError / DshUnsupportedModelInputError
export function buildDshProviderInjection(
  config: AIAssistantRuntimeConfig,
): DshProviderInjection {
  // info 不支持的 Provider 优先于缺密钥：先报真实根因
  const api = resolveDshInjectionApi(config);
  if (!api) {
    throw new DshUnsupportedProviderError(config.providerKey);
  }
  // info 文本输入能力校验（yuan 体系隐含恒真，保留签名供未来模态目录）
  if (!hasDshTextInput(config.capabilities?.supportsVision)) {
    throw new DshUnsupportedModelInputError(config.modelId);
  }
  // info 上下文窗口校验
  const contextWindow = config.capabilities?.contextWindow;
  if (!hasKnownDshContextWindow(contextWindow)) {
    throw new DshMissingContextWindowError(config.modelId);
  }
  // info API Key 校验
  if (!config.apiKey.trim()) {
    throw new DshMissingApiKeyError(config.providerKey);
  }

  const modelId = config.modelId;
  const supportsVision = config.capabilities?.supportsVision === true;
  // info 上下文窗口钳制到安全上限，避免异常配置
  const safeContextWindow = Math.min(contextWindow as number, MAX_CONTEXT_WINDOW);

  return {
    // info rc.7 通过 pi-ai 内建 google 目录路由访问 Google Generate Content
    providerName: api === 'google-generative-ai' ? 'google' : config.providerKey,
    api,
    baseUrl: formatDshBaseUrl(config.baseUrl, api),
    ...(config.headers && Object.keys(config.headers).length ? { headers: config.headers } : {}),
    apiKey: config.apiKey,
    modelId,
    modelConfig: {
      id: modelId,
      ...(config.capabilities?.maxOutputTokens ? {} : {}),
      contextWindow: safeContextWindow,
      maxTokens: clampMaxTokens(config.capabilities?.maxOutputTokens),
      input: supportsVision ? ['text', 'image'] : ['text'],
    },
  };
}

// info 钳制输出上限到合理范围，未配置时使用默认值
function clampMaxTokens(maxOutputTokens: number | undefined): number {
  if (typeof maxOutputTokens !== 'number' || !Number.isFinite(maxOutputTokens) || maxOutputTokens <= 0) {
    return DEFAULT_MAX_TOKENS;
  }
  return Math.min(Math.floor(maxOutputTokens), 64_000);
}

// info dsh 的 LLM 层为 pi-ai，遵循其各传输协议的 baseURL 规则
function formatDshBaseUrl(baseUrl: string, api: DshApi): string {
  const trimmed = baseUrl.trim().replace(/\/+$/, '');
  switch (api) {
    case 'openai-completions':
    case 'openai-responses':
      // info OpenAI 系 SDK 自行拼接路径，仅去尾部斜杠
      return trimmed;
    case 'google-generative-ai':
      // info Google SDK 需版本前缀根
      return appendPath(trimmed, 'v1beta');
    case 'anthropic-messages':
      // info Anthropic SDK 自行追加 /v1/messages，pi-ai 需要网关根而非带版本的 API 前缀
      return trimmed.replace(/\/v\d+(?:beta)?$/, '');
  }
}

// info 拼接路径段（避免重复拼接）
function appendPath(baseUrl: string, segment: string): string {
  return baseUrl.endsWith(`/${segment}`) ? baseUrl : `${baseUrl}/${segment}`;
}
