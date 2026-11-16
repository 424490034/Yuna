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
import {
  resolveCompactionLineForApi,
  resolveEffectiveCompactionTarget,
  type EffectiveCompactionTarget,
  type RemoteCompactionOverrideConfig,
} from './remoteCompactionOverrideCore';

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

/** 压缩目标选择原因 */
export type NativeCompactionSelectionReason =
  | 'current-model'
  | 'override'
  | 'override-unsupported-fallback-current'
  | 'unavailable';

/** 压缩目标选择入参 */
export interface NativeCompactionSelectionInput {
  /** 当前（主）模型能力判定输入 */
  main: NativeCompactionCapabilityInput;
  /** 压缩专用覆盖配置（缺省关闭） */
  override?: RemoteCompactionOverrideConfig;
}

/** 专用配置不可用回退记录（完整记录模型、协议与原因） */
export interface NativeCompactionOverrideFailure {
  /** 专用配置声明的模型 */
  modelId: string;
  /** 专用配置声明的协议 */
  apiProtocol: string;
  /** 不可用原因 */
  reason: string;
}

/** 压缩目标选择结果 */
export interface NativeCompactionSelection {
  /** 选择原因 */
  reason: NativeCompactionSelectionReason;
  /** 当前模型能力 */
  mainSupport: NativeCompactionSupport;
  /** 实际生效目标（回退时为主模型投影） */
  target: EffectiveCompactionTarget;
  /** 实际生效目标能力 */
  targetSupport: NativeCompactionSupport;
  /** 是否真的切换了模型或协议 */
  switched: boolean;
  /** 专用配置不可用回退记录（仅回退时存在） */
  overrideFailure?: NativeCompactionOverrideFailure;
}

/** 主模型的未覆盖目标投影 */
function projectMainTarget(main: NativeCompactionCapabilityInput): EffectiveCompactionTarget {
  return {
    overridden: false,
    apiProtocol: main.apiProtocol,
    modelId: main.modelId,
    line: resolveCompactionLineForApi(main.apiProtocol),
    modelOverridden: false,
    apiOverridden: false,
    reason: 'override-disabled',
  };
}

/**
 * 选择原生压缩目标
 *
 * 口径：
 * - 未启用专用配置：完全沿用当前模型（当前模型可用时不切换）；
 * - 专用配置生效且目标可用：采用专用模型/协议；
 * - 专用配置不可用：当前模型可用时回退当前模型并留下完整回退记录。
 *
 * @param input 当前模型能力与专用覆盖配置
 * @returns 选择结果（含能力与回退记录）
 */
export function selectNativeCompactionTarget(
  input: NativeCompactionSelectionInput,
): NativeCompactionSelection {
  const mainSupport = judgeNativeCompaction(input.main);
  const resolved = resolveEffectiveCompactionTarget({
    main: {
      ...(input.main.vendorId ? { vendorId: input.main.vendorId } : {}),
      apiProtocol: input.main.apiProtocol,
      modelId: input.main.modelId,
      ...(input.main.baseUrl ? { baseUrl: input.main.baseUrl } : {}),
    },
    ...(input.override ? { override: input.override } : {}),
  });
  // info 未启用专用配置：沿用当前模型，当前模型可用与否决定是否能走原生压缩
  if (!resolved.overridden) {
    return {
      reason: mainSupport.supported ? 'current-model' : 'unavailable',
      mainSupport,
      target: projectMainTarget(input.main),
      targetSupport: mainSupport,
      switched: false,
    };
  }
  const targetSupport = judgeNativeCompaction({
    ...input.main,
    apiProtocol: resolved.apiProtocol,
    modelId: resolved.modelId,
    // info 显式压缩配置等价于声明该端点支持原生压缩
    remoteCompactionEnabled: true,
  });
  if (targetSupport.supported && targetSupport.line !== 'none') {
    return {
      reason: 'override',
      mainSupport,
      target: resolved,
      targetSupport,
      switched: resolved.modelOverridden || resolved.apiOverridden,
    };
  }
  // info 专用配置不可用：当前模型可用时回退当前模型，并保留完整回退记录
  if (mainSupport.supported && mainSupport.line !== 'none') {
    return {
      reason: 'override-unsupported-fallback-current',
      mainSupport,
      target: projectMainTarget(input.main),
      targetSupport: mainSupport,
      switched: false,
      overrideFailure: {
        modelId: resolved.modelId,
        apiProtocol: resolved.apiProtocol,
        reason: targetSupport.reason ?? resolved.reason ?? 'override-unsupported',
      },
    };
  }
  return {
    reason: 'unavailable',
    mainSupport,
    target: resolved,
    targetSupport,
    switched: resolved.modelOverridden || resolved.apiOverridden,
    overrideFailure: {
      modelId: resolved.modelId,
      apiProtocol: resolved.apiProtocol,
      reason: targetSupport.reason ?? resolved.reason ?? 'override-unsupported',
    },
  };
}
