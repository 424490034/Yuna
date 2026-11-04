import type { ModelCapabilities } from '../core/types';

/**
 * requestCompatPolicyCore — 请求字段兼容轴解析（纯函数，无 IO）
 *
 * 以「协议 + 厂商 + 模型家族」为键的最小请求字段兼容矩阵，收编端点级字段口径：
 * - maxTokensField：输出上限字段名（网关侧口径与模型代际启发式解耦）；
 * - supportsDeveloperRole：system 消息是否可改写为 developer 角色（推理模型生效）；
 * - supportsUsageInStreaming：流式响应是否回传 usage（false 时省略 stream_options）。
 *
 * 未命中矩阵返回空对象/原样透传能力位，请求组装行为与历史逐位一致。
 */

/** 字段兼容轴（本批落地三轴；后续批次按矩阵扩展） */
export interface WireCompatAxes {
  /** 输出上限 wire 字段名（声明后优先于推理模型启发式） */
  maxTokensField?: 'max_tokens' | 'max_completion_tokens';
  /** 是否支持 developer 角色发送 system 提示（缺省视为不支持，行为不变） */
  supportsDeveloperRole?: boolean;
  /** 流式响应是否回传 usage（缺省 true；false 时省略 stream_options） */
  supportsUsageInStreaming?: boolean;
}

/** 轴解析输入（运行时配置的最小切片） */
export interface WireCompatAxesInput {
  modelId: string;
  vendorId: string;
  apiProtocol: string;
}

/** 归一化为小写去空白 */
function normalize(value: string): string {
  return value.trim().toLowerCase();
}

/** 取纯模型名（代理路由 id 形如 'deepseek/deepseek-chat'，按纯名匹配家族） */
function pureModelName(modelId: string): string {
  return normalize(modelId).split('/').pop() ?? normalize(modelId);
}

/** 厂商前缀家族规则：命中任一前缀即视为该家族 */
function matchesFamilyPrefix(modelName: string, prefixes: readonly string[]): boolean {
  return prefixes.some((prefix) => modelName.startsWith(prefix));
}

/** 不支持 developer 角色的厂商（官方端点按 system 处理更稳） */
const DEVELOPER_ROLE_UNSUPPORTED_VENDORS = ['deepseek', 'zhipu'] as const;

/** 不支持 developer 角色的模型家族前缀 */
const DEVELOPER_ROLE_UNSUPPORTED_PREFIXES = [
  'deepseek',
  'glm',
  'kimi',
  'minimax',
  'qwen',
  'mimo',
] as const;

/** 输出上限字段固定走 max_tokens 的模型家族前缀（网关按旧字段校验） */
const MAX_TOKENS_FIELD_FAMILIES = ['deepseek', 'glm', 'kimi', 'minimax', 'qwen', 'mimo'] as const;

/**
 * 解析请求字段兼容轴（仅 chat/completions 协议声明；其余协议返回空对象）：
 * - deepseek/glm/kimi/minimax/qwen/mimo 家族：system 保持角色、输出上限走 max_tokens；
 * - cerebras：流式不回传 usage（stream_options 会整体 400）；
 * - openai 官方：推理模型支持 developer 角色。
 */
export function resolveWireCompatAxes(input: WireCompatAxesInput): WireCompatAxes {
  if (normalize(input.apiProtocol) !== 'openai-completions') {
    return {};
  }

  const vendor = normalize(input.vendorId);
  const modelName = pureModelName(input.modelId);
  const axes: WireCompatAxes = {};

  if (
    (DEVELOPER_ROLE_UNSUPPORTED_VENDORS as readonly string[]).includes(vendor) ||
    matchesFamilyPrefix(modelName, DEVELOPER_ROLE_UNSUPPORTED_PREFIXES)
  ) {
    axes.supportsDeveloperRole = false;
  } else if (vendor === 'openai') {
    axes.supportsDeveloperRole = true;
  }

  if (matchesFamilyPrefix(modelName, MAX_TOKENS_FIELD_FAMILIES)) {
    axes.maxTokensField = 'max_tokens';
  }

  if (vendor === 'cerebras') {
    axes.supportsUsageInStreaming = false;
  }

  return axes;
}

/**
 * 将兼容轴注入能力位（copy-on-write）：命中矩阵时写入声明字段，未命中返回原对象。
 * 已有显式值不覆盖（调用方显式声明优先于家族推断）。
 */
export function applyWireCompatAxesToCapabilities(
  caps: ModelCapabilities,
  modelId: string,
  vendorId: string,
  apiProtocol: string | undefined,
): ModelCapabilities {
  if (!apiProtocol) {
    return caps;
  }
  const axes = resolveWireCompatAxes({ modelId, vendorId, apiProtocol });
  const keys = Object.keys(axes) as Array<keyof WireCompatAxes>;
  if (keys.length === 0) {
    return caps;
  }
  const next: ModelCapabilities = { ...caps };
  for (const key of keys) {
    if (next[key] === undefined) {
      // info 仅在能力位未声明时注入，避免覆盖调用方显式值
      (next as unknown as Record<string, unknown>)[key] = axes[key];
    }
  }
  return next;
}
