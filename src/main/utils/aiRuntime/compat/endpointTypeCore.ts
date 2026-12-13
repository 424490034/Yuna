/**
 * endpointTypeCore — serving-engine 端点类型词表与保守模糊匹配（纯函数，无 IO）
 *
 * 口径：
 * - 端点类型即本地推理后端/网关的 wire 名称（sglang/tensorrt-llm/...），
 *   自定义 provider 可用 models 配置的 type 或自身名称携带该类型；
 * - closestValue 只做保守纠偏：别名、大小写/标点归一、唯一缩写、<=2 编辑距离；
 * - 未命中返回 undefined，调用方保持历史行为（零漂移）。
 */
import { closestValue } from './closestValueCore';

// info 兼容轴取值：保留 closestValue 对外导出（实现见 closestValueCore）
export { closestValue };

/** 兼容轴取值：端点类型 id 词表（本地推理引擎与常见 OpenAI 兼容后端） */
export const ENDPOINT_TYPE_IDS = [
  'sglang',
  'tensorrt-llm',
  'dynamo',
  'lmdeploy',
  'mlx-lm',
  'mistral.rs',
  'tabbyapi',
  'koboldcpp',
  'localai',
  'xinference',
  'vllm',
  'ollama',
  'lm-studio',
  'llama.cpp',
] as const;

/** 端点类型 id 联合类型 */
export type EndpointTypeId = (typeof ENDPOINT_TYPE_IDS)[number];

/** 共享同一 wire 的引擎名到端点类型的别名映射（如 aphrodite → vllm） */
export const ENDPOINT_TYPE_ALIASES: Readonly<Record<string, EndpointTypeId>> = {
  // vLLM 派生服务与 NIM 的 vLLM 镜像共用该 wire
  aphrodite: 'vllm',
  sonar: 'vllm',
  nim: 'vllm',
  // TensorRT-LLM 的常见缩写
  trtllm: 'tensorrt-llm',
  'trtllm-serve': 'tensorrt-llm',
  // TabbyAPI 是 ExLlamaV2/V3 的 OpenAI 服务前端
  exllama: 'tabbyapi',
  exllamav2: 'tabbyapi',
  exllamav3: 'tabbyapi',
  // llamafile/llama-server 内置 llama.cpp
  llamafile: 'llama.cpp',
  'llama-server': 'llama.cpp',
};

/** 端点类型 id 词表（有序，供 closestValue 使用） */
const ENDPOINT_VOCABULARY: readonly string[] = ENDPOINT_TYPE_IDS;

/** 端点类型别名键集合（供名称携带匹配遍历） */
const ALIAS_ENTRIES = Object.entries(ENDPOINT_TYPE_ALIASES);

/** 是否为已登记的端点类型 id */
export function isEndpointType(value: string): boolean {
  return (ENDPOINT_TYPE_IDS as readonly string[]).includes(value);
}

/** 全部端点类型 id（升序副本） */
export function endpointTypes(): readonly string[] {
  return [...ENDPOINT_TYPE_IDS].sort();
}

/** 端点类型别名（引擎名 → 端点类型 id） */
export function endpointTypeAliases(): Readonly<Record<string, string>> {
  return ENDPOINT_TYPE_ALIASES;
}

/** 名称是否携带类型：等同 `X`、以 `X-…` 开头或以 `…-X` 结尾 */
function carriesLabel(name: string, label: string): boolean {
  return name === label || name.startsWith(`${label}-`) || name.endsWith(`-${label}`);
}

/**
 * 名称携带的端点类型：一个类型或别名 `X` 被名称本身、前缀或后缀携带。
 * 名称同时携带两个不同类型时视为未携带。
 *
 * @example endpointTypeOfName("acme-sglang") // "sglang"
 * @example endpointTypeOfName("aphrodite-prod") // "vllm"
 */
export function endpointTypeOfName(name: string): string | undefined {
  const normalized = name.trim().toLowerCase();
  if (normalized.length === 0) {
    return undefined;
  }
  // 名称携带的类型集合（去重）
  const carried = new Set<string>();
  for (const type of ENDPOINT_TYPE_IDS) {
    if (carriesLabel(normalized, type)) {
      carried.add(type);
    }
  }
  for (const [alias, type] of ALIAS_ENTRIES) {
    if (carriesLabel(normalized, alias)) {
      carried.add(type);
    }
  }
  const [only] = carried;
  return carried.size === 1 ? only : undefined;
}

/**
 * 配置值最可能表示的端点类型：名称携带优先，其次保守模糊匹配。
 * 无接近值返回 undefined。
 */
export function closestEndpointType(value: string): string | undefined {
  return (
    endpointTypeOfName(value) ??
    closestValue(value, ENDPOINT_VOCABULARY, ENDPOINT_TYPE_ALIASES)
  );
}

/** provider 配置切片：显式 type、发现协议与 api */
export interface ProviderEndpointConfig {
  type?: string;
  discovery?: { type: string };
  api?: string;
  baseUrl?: string;
}

/** 端点类型是否由发现协议暗示：发现协议名即端点类型 id */
export function impliedEndpointType(discoveryType: string): string | undefined {
  const normalized = discoveryType.trim().toLowerCase();
  return isEndpointType(normalized) ? normalized : undefined;
}

/** provider 的 api；显式端点 type 默认落到 OpenAI chat completions */
export function resolveProviderApi(config: {
  api?: string;
  type?: string;
}): string | undefined {
  return config.api ?? (config.type ? 'openai-completions' : undefined);
}

/**
 * provider 的端点类型：显式 type、发现协议暗示、名称携带，最后回退已探测缓存结果。
 * knownProvider 用于声称“已知（目录）provider 名称不暗示类型”，缺省全部允许名称推断。
 */
export function resolveProviderEndpointType(
  provider: string,
  config: ProviderEndpointConfig,
  detected?: string,
  knownProvider?: (id: string) => boolean,
): string | undefined {
  if (config.type !== undefined) {
    return config.type;
  }
  const discovered = config.discovery
    ? impliedEndpointType(config.discovery.type)
    : undefined;
  if (discovered !== undefined) {
    return discovered;
  }
  const nameImplies = knownProvider?.(provider) === true ? undefined : endpointTypeOfName(provider);
  return (nameImplies ?? detected);
}

/**
 * 可进行指纹探测的 baseUrl：仅自定义 provider、OpenAI chat completions、http(s)，
 * 且配置/发现协议/名称均未暗示端点类型时返回 baseUrl，否则 undefined。
 */
export function endpointTypeProbeBaseUrl(
  provider: string,
  config: ProviderEndpointConfig,
  knownProvider?: (id: string) => boolean,
): string | undefined {
  const { baseUrl } = config;
  if (!baseUrl || !/^https?:\/\//i.test(baseUrl)) {
    return undefined;
  }
  if (knownProvider?.(provider) === true) {
    return undefined;
  }
  if (resolveProviderApi(config) !== 'openai-completions') {
    return undefined;
  }
  return resolveProviderEndpointType(provider, config) === undefined ? baseUrl : undefined;
}
