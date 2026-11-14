/**
 * 压缩专用端点/模型覆盖解析
 *
 * 口径：默认关闭，压缩沿用主模型与主协议；显式启用后压缩模型与压缩协议
 * 可独立于主模型，并按压缩端点选择原生压缩适配器（线路由协议派生）。
 */

/** 压缩适配器可用的协议集合 */
export const COMPACTION_ADAPTER_APIS = ['anthropic-messages', 'openai-responses'] as const;

/** 压缩适配器协议 */
export type CompactionAdapterApi = (typeof COMPACTION_ADAPTER_APIS)[number];

/** 压缩覆盖配置（provider 配置层可选字段） */
export interface RemoteCompactionOverrideConfig {
  /** 是否启用压缩专用配置（缺省关闭） */
  enabled?: boolean;
  /** 压缩端点协议覆盖（anthropic-messages / openai-responses） */
  api?: string;
  /** 压缩模型覆盖（允许与主模型不同） */
  model?: string;
}

/** 主模型运行时身份 */
export interface CompactionMainModelIdentity {
  /** 厂商标识 */
  vendorId?: string;
  /** 主模型协议 */
  apiProtocol: string;
  /** 主模型 id */
  modelId: string;
  /** 主模型端点地址 */
  baseUrl?: string;
}

/** 覆盖解析说明 */
export type CompactionOverrideReason = 'override-disabled' | 'override-api-unsupported';

/** 生效的压缩目标 */
export interface EffectiveCompactionTarget {
  /** 是否启用了专用覆盖 */
  overridden: boolean;
  /** 生效协议（非法覆盖回退主协议） */
  apiProtocol: string;
  /** 生效模型 id */
  modelId: string;
  /** 生效原生压缩线路（协议不支持时为 null） */
  line: 'anthropic-messages' | 'responses' | null;
  /** 是否覆盖了模型 */
  modelOverridden: boolean;
  /** 是否覆盖了协议 */
  apiOverridden: boolean;
  /** 覆盖未生效原因（用于可观测） */
  reason?: CompactionOverrideReason;
}

/** 判断协议是否可作为压缩适配器 */
export function isCompactionAdapterApi(api: string): api is CompactionAdapterApi {
  return (COMPACTION_ADAPTER_APIS as readonly string[]).includes(api);
}

/** 由适配器协议派生原生压缩线路 */
export function resolveCompactionLineForApi(
  api: string,
): EffectiveCompactionTarget['line'] {
  if (api === 'anthropic-messages') {
    return 'anthropic-messages';
  }
  if (api === 'openai-responses') {
    return 'responses';
  }
  return null;
}

/**
 * 解析生效的压缩目标
 *
 * 未启用覆盖时完全沿用主模型；启用后优先采用合法协议覆盖，
 * 非法协议回退主协议并标注原因（不静默改变线路）。
 *
 * @param input 主模型身份与可选覆盖配置
 * @returns 生效压缩目标
 */
export function resolveEffectiveCompactionTarget(input: {
  /** 主模型运行时身份 */
  main: CompactionMainModelIdentity;
  /** 压缩专用覆盖配置 */
  override?: RemoteCompactionOverrideConfig;
}): EffectiveCompactionTarget {
  const { main, override } = input;
  const fallback: EffectiveCompactionTarget = {
    overridden: false,
    apiProtocol: main.apiProtocol,
    modelId: main.modelId,
    line: resolveCompactionLineForApi(main.apiProtocol),
    modelOverridden: false,
    apiOverridden: false,
    reason: 'override-disabled',
  };
  if (!override || override.enabled !== true) {
    return fallback;
  }
  const requestedApi = (override.api ?? '').trim();
  const apiOverridden = requestedApi.length > 0 && requestedApi !== main.apiProtocol;
  const apiProtocol = apiOverridden
    ? isCompactionAdapterApi(requestedApi)
      ? requestedApi
      : main.apiProtocol
    : main.apiProtocol;
  const requestedModel = (override.model ?? '').trim();
  const modelId = requestedModel.length > 0 ? requestedModel : main.modelId;
  return {
    overridden: true,
    apiProtocol,
    modelId,
    line: resolveCompactionLineForApi(apiProtocol),
    modelOverridden: modelId !== main.modelId,
    apiOverridden: apiProtocol !== main.apiProtocol,
    // info 非法协议覆盖回退主协议：线路不变，但显式标注原因便于排查
    ...(apiOverridden && apiProtocol === main.apiProtocol
      ? { reason: 'override-api-unsupported' as const }
      : {}),
  };
}
