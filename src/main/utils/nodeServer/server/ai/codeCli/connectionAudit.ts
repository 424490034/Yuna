// info 编码 CLI 连接对账纯函数（磁盘配置提取 + 与面板所选连接比对）
// info 提取规则与写配置侧 builder 一一对应，只读不写，解析失败字段降级为 null

import type { CliConfigTarget, FileConfiguredCli } from '../../../../../../shared/types/codeCli';
import { YUNA_ENV_PREFIX } from '../../../../aiRuntime/codeCli/constants';
import {
  parseJsonOrNull,
  parseTomlOrNull,
  parseYamlOrNull,
  providerKey,
} from '../../../../aiRuntime/codeCli/configRender';
import { isHermesManagedRef } from '../../../../aiRuntime/codeCli/configBuilders/hermes';
import {
  MINIMAX_DEFAULT_MODEL_KEY,
  MINIMAX_DEFAULT_MODEL_REF_PREFIX,
  MINIMAX_PROVIDER_TABLE_KEY,
} from '../../../../aiRuntime/codeCli/constants';
import { stripGeminiGatewayModelSuffix } from '../../../../../../shared/utils/apiGateway';

// info 磁盘连接快照（null 表示磁盘无该字段或解析失败）
export interface DiskConnection {
  baseUrl: string | null;
  model: string | null;
}

// info 面板当前所选连接（网关模式 model 为地址格式 providerId:model[@yuan]）
export interface ExpectedConnection {
  providerId: string;
  model: string;
  gateway: boolean;
  baseUrl: string | null;
}

// info 对账结果（matches=false 时渲染层展示警示条）
export interface ConnectionComparison {
  matches: boolean;
  current: ExpectedConnection;
  onDisk: DiskConnection | null;
}

// info 受管 provider key（写配置侧 providerKey 同口径规则：语义名加平台前缀）
function managedKey(providerName: string): string {
  return providerKey(providerName);
}

// info 读取 JSON 文件中的字符串字段（缺文件/解析失败/类型不符返回 null）
function jsonString(files: Partial<Record<CliConfigTarget, string>>, target: CliConfigTarget): Record<string, unknown> | null {
  const content = files[target];
  if (!content) return null;
  return parseJsonOrNull(content);
}

// info 提取 claude 磁盘连接（settings.json env 段受管键）
function extractClaude(files: Partial<Record<CliConfigTarget, string>>): DiskConnection {
  const settings = jsonString(files, 'claude-settings');
  const env = settings && typeof settings.env === 'object' && settings.env ? (settings.env as Record<string, unknown>) : null;
  return {
    baseUrl: env && typeof env.ANTHROPIC_BASE_URL === 'string' ? env.ANTHROPIC_BASE_URL : null,
    model: env && typeof env.ANTHROPIC_MODEL === 'string' ? env.ANTHROPIC_MODEL : null,
  };
}

// info 提取 codex 磁盘连接（config.toml 顶层 model + 受管 provider base_url）
function extractCodex(files: Partial<Record<CliConfigTarget, string>>): DiskConnection {
  const toml = files['codex-config'] ? parseTomlOrNull(files['codex-config']) : null;
  if (!toml) return { baseUrl: null, model: null };
  const model = typeof toml.model === 'string' ? toml.model : null;
  const providers = toml.model_providers && typeof toml.model_providers === 'object'
    ? (toml.model_providers as Record<string, unknown>)
    : null;
  const managed = providers?.[managedKey('codex')] as Record<string, unknown> | undefined;
  return {
    baseUrl: managed && typeof managed.base_url === 'string' ? managed.base_url : null,
    model,
  };
}

// info 提取 qwen 磁盘连接（settings.json model.name + modelProviders.openai 受管条目）
function extractQwen(files: Partial<Record<CliConfigTarget, string>>): DiskConnection {
  const settings = jsonString(files, 'qwen-settings');
  const model = settings && typeof settings.model === 'object' && settings.model
    ? (settings.model as Record<string, unknown>).name
    : null;
  const providers = settings && typeof settings.modelProviders === 'object' && settings.modelProviders
    ? (settings.modelProviders as Record<string, unknown>).openai
    : null;
  // info 受管条目识别：envKey 以 YUNA_ 开头（与写盘侧一致），用户自配条目不参与对账
  const managed = Array.isArray(providers)
    ? (providers.find(
        (item) =>
          item &&
          typeof item === 'object' &&
          typeof (item as Record<string, unknown>).envKey === 'string' &&
          ((item as Record<string, unknown>).envKey as string).startsWith(YUNA_ENV_PREFIX),
      ) as Record<string, unknown> | undefined)
    : null;
  return {
    baseUrl: managed && typeof managed.baseUrl === 'string' ? managed.baseUrl : null,
    model: typeof model === 'string' ? model : null,
  };
}

// info 提取 kimi 磁盘连接（config.toml 受管 models/providers 表）
function extractKimi(files: Partial<Record<CliConfigTarget, string>>): DiskConnection {
  const toml = files['kimi-config'] ? parseTomlOrNull(files['kimi-config']) : null;
  if (!toml) return { baseUrl: null, model: null };
  const key = managedKey('kimi');
  const providers = toml.providers && typeof toml.providers === 'object'
    ? (toml.providers as Record<string, unknown>)
    : null;
  const managedProvider = providers?.[key] as Record<string, unknown> | undefined;
  const models = toml.models && typeof toml.models === 'object'
    ? (toml.models as Record<string, unknown>)
    : null;
  const managedModel = models?.[key] as Record<string, unknown> | undefined;
  return {
    baseUrl: managedProvider && typeof managedProvider.base_url === 'string' ? managedProvider.base_url : null,
    model: managedModel && typeof managedModel.model === 'string' ? managedModel.model : null,
  };
}

// info 提取 pi 磁盘连接（settings.json defaultModel + models.json 受管 provider baseUrl）
function extractPi(files: Partial<Record<CliConfigTarget, string>>): DiskConnection {
  const settings = jsonString(files, 'pi-settings');
  const model = settings && typeof settings.defaultModel === 'string' ? settings.defaultModel : null;
  const models = jsonString(files, 'pi-models');
  const providers = models && typeof models.providers === 'object' && models.providers
    ? (models.providers as Record<string, unknown>)
    : null;
  const managed = providers?.[managedKey('pi')] as Record<string, unknown> | undefined;
  return {
    baseUrl: managed && typeof managed.baseUrl === 'string' ? managed.baseUrl : null,
    model,
  };
}

// info 提取 opencode 磁盘连接（model 为 key/model 格式需拆分）
function extractOpenCode(files: Partial<Record<CliConfigTarget, string>>): DiskConnection {
  const config = jsonString(files, 'opencode-config');
  const rawModel = config && typeof config.model === 'string' ? config.model : null;
  const model = rawModel?.includes('/') ? rawModel.slice(rawModel.indexOf('/') + 1) : rawModel;
  const providers = config && typeof config.provider === 'object' && config.provider
    ? (config.provider as Record<string, unknown>)
    : null;
  const managed = providers?.[managedKey('opencode')] as Record<string, unknown> | undefined;
  const options = managed && typeof managed.options === 'object' && managed.options
    ? (managed.options as Record<string, unknown>)
    : null;
  return {
    baseUrl: options && typeof options.baseURL === 'string' ? options.baseURL : null,
    model,
  };
}

// info 提取 hermes 磁盘连接（config.yaml model 段 + .env 真实密钥）
function extractHermes(files: Partial<Record<CliConfigTarget, string>>): DiskConnection {
  const yamlText = files['hermes-config'];
  const config = yamlText ? parseYamlOrNull(yamlText) : null;
  if (!config) return { baseUrl: null, model: null };
  const modelSection =
    config.model && typeof config.model === 'object' ? (config.model as Record<string, unknown>) : null;
  // info 受管判据与清理侧一致：api_key 为平台 env 引用才参与对账，用户手填密钥视为自有配置
  if (!modelSection || !isHermesManagedRef(modelSection.api_key)) return { baseUrl: null, model: null };
  return {
    baseUrl: typeof modelSection.base_url === 'string' ? modelSection.base_url : null,
    model: typeof modelSection.default === 'string' ? modelSection.default : null,
  };
}

// info 提取 minimax 磁盘连接（config.yaml custom_provider 受管条目 + defaultModel）
function extractMinimax(files: Partial<Record<CliConfigTarget, string>>): DiskConnection {
  const yamlText = files['minimax-config'];
  const config = yamlText ? parseYamlOrNull(yamlText) : null;
  if (!config) return { baseUrl: null, model: null };
  const key = managedKey('minimax');
  const table = config[MINIMAX_PROVIDER_TABLE_KEY];
  const provider =
    table && typeof table === 'object'
      ? (table as Record<string, unknown>)[key]
      : undefined;
  const providerRecord =
    provider && typeof provider === 'object' ? (provider as Record<string, unknown>) : null;
  const options =
    providerRecord && typeof providerRecord.options === 'object' && providerRecord.options
      ? (providerRecord.options as Record<string, unknown>)
      : null;
  const defaultModel = config[MINIMAX_DEFAULT_MODEL_KEY];
  const managedPrefix =
    typeof defaultModel === 'string'
      ? `${MINIMAX_DEFAULT_MODEL_REF_PREFIX}${key}/`
      : '';
  // info 仅当 defaultModel 指向受管供应商时才参与对账，用户自选模型视为自有配置
  const model =
    managedPrefix && typeof defaultModel === 'string' && defaultModel.startsWith(managedPrefix)
      ? defaultModel.slice(managedPrefix.length)
      : null;
  if (!providerRecord) return { baseUrl: null, model: null };
  return {
    baseUrl: options && typeof options.baseURL === 'string' ? options.baseURL : null,
    model,
  };
}

/**
 * 从磁盘配置文件内容提取当前连接（baseUrl/model）
 * 非文件配置工具或全部文件缺失时返回 null 字段快照，不抛错
 */
export function extractConnectionFromFiles(
  toolId: string,
  files: Partial<Record<CliConfigTarget, string>>,
): DiskConnection {
  switch (toolId as FileConfiguredCli) {
    case 'claude-code':
      return extractClaude(files);
    case 'openai-codex':
      return extractCodex(files);
    case 'qwen-code':
      return extractQwen(files);
    case 'kimi-code':
      return extractKimi(files);
    case 'pi':
      return extractPi(files);
    case 'opencode':
      return extractOpenCode(files);
    case 'hermes':
      return extractHermes(files);
    case 'minimax-code':
      return extractMinimax(files);
    default:
      return { baseUrl: null, model: null };
  }
}

// info 模型比对：剥离 gemini 网关哨兵后比较（写盘与网关解析同口径规则）
// info 地址型升级兼容：expected 为 providerId:modelId 地址时，磁盘裸名（旧版写入）视为等价，
// info 避免升级后存量配置立即误报漂移（裸名与地址在网关按优先级路由时语义一致）
function modelsEqual(expected: string, onDisk: string | null): boolean {
  if (!onDisk) return false;
  const normalizedExpected = stripGeminiGatewayModelSuffix(expected);
  const normalizedOnDisk = stripGeminiGatewayModelSuffix(onDisk);
  if (normalizedExpected === normalizedOnDisk) return true;
  const separatorIndex = normalizedExpected.indexOf(':');
  if (separatorIndex <= 0) return false;
  return (
    normalizedExpected.slice(separatorIndex + 1) === normalizedOnDisk &&
    !normalizedOnDisk.includes(':')
  );
}

/**
 * 比对面板所选连接与磁盘连接
 * 模型必比；baseUrl 磁盘缺失（CLI 用默认端点）不视为不一致，仅在两边都有值且不同时报不匹配
 */
export function buildConnectionComparison(
  expected: ExpectedConnection,
  onDisk: DiskConnection | null,
): ConnectionComparison {
  const modelMatches = modelsEqual(expected.model, onDisk?.model ?? null);
  const baseUrlMatches =
    !expected.baseUrl ||
    !onDisk?.baseUrl ||
    expected.baseUrl === onDisk.baseUrl;
  return {
    matches: modelMatches && baseUrlMatches,
    current: expected,
    onDisk,
  };
}
