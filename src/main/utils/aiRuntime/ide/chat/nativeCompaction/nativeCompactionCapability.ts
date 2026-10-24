/**
 * 原生压缩能力判定
 *
 * 判定输入为三元组 `(vendorId, apiProtocol, modelId)` 与端点上下文。
 * 禁止按厂商粗判：同一 `anthropic-messages` 协议下，官方端点、
 * 自建代理、Bedrock 路由、聚合端点的原生压缩可用性完全不同。
 */
import {
  ANTHROPIC_MESSAGES_PROTOCOL,
  BEDROCK_CONVERSE_PROTOCOL,
  classifyCompactionEndpoint,
  isAggregatedVendor,
  isBedrockVendor,
  resolveNativeCompactionBaseUrl,
} from './nativeCompactionEndpointCore';
import {
  ANTHROPIC_MESSAGES_MODEL_RULES,
  BEDROCK_CONVERSE_MODEL_RULES,
  isModelInNativeCompactionAllowlist,
} from './nativeCompactionModelRules';

/** 不可用原因标识（用于可观测） */
export const NativeCompactionReason = {
  /** 全局开关关闭 */
  Disabled: 'native-compaction-disabled',
  /** 协议不属于原生压缩线路 */
  ProtocolNotSupported: 'protocol-not-supported',
  /** 模型不在支持名录内 */
  ModelNotInAllowlist: 'model-not-in-allowlist',
  /** 端点不在支持清单内 */
  EndpointNotSupported: 'endpoint-not-supported',
  /** 聚合型端点，永久不支持 */
  AggregatedEndpoint: 'aggregated-endpoint',
  /** 端点显式关闭了原生压缩 */
  RemoteDisabled: 'remote-compaction-disabled',
} as const;

/** 原生压缩能力判定输入 */
export interface NativeCompactionCapabilityInput {
  /** 厂商标识 */
  vendorId: string;
  /** API 协议标识 */
  apiProtocol: string;
  /** 模型标识 */
  modelId: string;
  /** 生效端点地址；缺省时按厂商默认端点推导 */
  baseUrl?: string;
  /** 端点是否显式声明支持原生压缩 */
  remoteCompactionEnabled?: boolean;
  /** 全局开关；显式为 false 时整条线路不可用 */
  nativeCompactionEnabled?: boolean;
}

/** 原生压缩能力判定结果 */
export interface NativeCompactionSupport {
  /** 是否支持服务端压缩 */
  supported: boolean;
  /** 压缩线路标识 */
  line: 'anthropic-messages' | 'bedrock-converse' | 'responses' | 'none';
  /** 不可用原因（用于可观测） */
  reason?: string;
}

/** 构造不可用结果 */
function unsupported(
  reason: string,
  line: NativeCompactionSupport['line'] = 'none',
): NativeCompactionSupport {
  return { supported: false, line, reason };
}

/**
 * 判定 Anthropic Messages 线路的原生压缩能力
 *
 * 模型先过名录闸门，再过端点闸门；端点显式声明支持时可放行自建代理。
 */
function judgeAnthropicMessagesLine(
  input: NativeCompactionCapabilityInput,
  vendorId: string,
  baseUrl: string | undefined,
): NativeCompactionSupport {
  const endpointKind = classifyCompactionEndpoint(baseUrl);
  if (endpointKind === 'official-anthropic' || endpointKind === 'bedrock-anthropic') {
    return { supported: true, line: 'anthropic-messages' };
  }
  if (endpointKind === 'bedrock-runtime' && isBedrockVendor(vendorId)) {
    return { supported: true, line: 'anthropic-messages' };
  }
  if (input.remoteCompactionEnabled === true) {
    return { supported: true, line: 'anthropic-messages' };
  }
  return unsupported(NativeCompactionReason.EndpointNotSupported);
}

/**
 * 判定 Bedrock Converse 线路的原生压缩能力
 *
 * AWS 运行时端点默认可用；其余端点（含网关）需显式声明支持。
 */
function judgeBedrockConverseLine(
  input: NativeCompactionCapabilityInput,
  baseUrl: string | undefined,
): NativeCompactionSupport {
  if (input.remoteCompactionEnabled === true) {
    return { supported: true, line: 'bedrock-converse' };
  }
  const endpointKind = classifyCompactionEndpoint(baseUrl);
  if (endpointKind === 'bedrock-runtime' || !baseUrl) {
    return { supported: true, line: 'bedrock-converse' };
  }
  return unsupported(NativeCompactionReason.EndpointNotSupported);
}

/**
 * 判定原生压缩能力
 *
 * 输入三元组 `(vendorId, apiProtocol, modelId)` 与端点上下文，
 * 输出压缩线路与不可用原因。
 */
export function judgeNativeCompaction(
  input: NativeCompactionCapabilityInput,
): NativeCompactionSupport {
  const vendorId = input.vendorId.trim().toLowerCase();
  const apiProtocol = input.apiProtocol.trim().toLowerCase();
  const modelId = input.modelId.trim();

  if (input.nativeCompactionEnabled === false) {
    return unsupported(NativeCompactionReason.Disabled);
  }

  if (input.remoteCompactionEnabled === false) {
    return unsupported(NativeCompactionReason.RemoteDisabled);
  }

  // info Responses 线路：官方 OpenAI 端点或显式声明支持的端点可用，避免默认向未支持端点发送 compaction_trigger
  if (
    apiProtocol === 'openai-responses' &&
    (input.remoteCompactionEnabled === true ||
      (input.baseUrl ?? '').toLowerCase().includes('api.openai.com'))
  ) {
    return { supported: true, line: 'responses' };
  }

  if (apiProtocol !== ANTHROPIC_MESSAGES_PROTOCOL && apiProtocol !== BEDROCK_CONVERSE_PROTOCOL) {
    return unsupported(NativeCompactionReason.ProtocolNotSupported);
  }

  if (isAggregatedVendor(vendorId)) {
    return unsupported(NativeCompactionReason.AggregatedEndpoint);
  }

  const baseUrl = resolveNativeCompactionBaseUrl({
    baseUrl: input.baseUrl,
    vendorId,
    envBaseUrl: process.env.ANTHROPIC_BASE_URL,
  });

  if (apiProtocol === BEDROCK_CONVERSE_PROTOCOL) {
    if (!isModelInNativeCompactionAllowlist(modelId, BEDROCK_CONVERSE_MODEL_RULES)) {
      return unsupported(NativeCompactionReason.ModelNotInAllowlist);
    }
    return judgeBedrockConverseLine(input, baseUrl);
  }

  if (!isModelInNativeCompactionAllowlist(modelId, ANTHROPIC_MESSAGES_MODEL_RULES)) {
    return unsupported(NativeCompactionReason.ModelNotInAllowlist);
  }
  return judgeAnthropicMessagesLine(input, vendorId, baseUrl);
}
