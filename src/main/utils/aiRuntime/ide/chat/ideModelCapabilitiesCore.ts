/**
 * ideModelCapabilitiesCore — IDE 模型运行时能力合并纯核心
 *
 * 职责：把模式/发现能力推断、用户显式多模态开关与已解析上下文窗口合并为
 * 运行时配置的 capabilities 对象，使平台账户与本地 provider 两条解析链
 * 对视觉、思考回放与上下文窗口保持同一口径。
 */
import type { ThinkingPresenceCapabilities } from '../../core/modelCapabilities';
import { resolveModelCapabilities } from '../../core/modelCapabilities';
import type { DiscoveredModelMetadata } from '../../../aiHelper/ai/provider/discoveredModelMetadataCore';
import { DEFAULT_IDE_CONTEXT_WINDOW_TOKENS } from '../../../../../shared/ai/ideContextWindow';

/** 能力合并输入 */
export interface IdeModelCapabilitiesResolveInput {
  /** 模型请求名（模式/发现能力推断用） */
  modelId: string;
  /** 厂商标识 */
  vendorId: string;
  /** API 协议 */
  apiProtocol?: string;
  /** 显式多模态开关或默认视觉规则产出的覆盖 */
  visionOverride?: { supportsVision: true } | undefined;
  /** provider 目录读取的发现元数据（优先于模式推断） */
  discoveredMetadata?: DiscoveredModelMetadata;
  /** 已解析的上下文窗口（显式配置/更大上下文开关/发现元数据） */
  contextWindowTokens?: number;
}

/**
 * 合并 IDE 运行时能力对象：
 * - 视觉：显式开关开启优先，其次发现元数据，再次模式/发现能力推断；
 * - 上下文窗口：已解析窗口优先，其次发现元数据/模式推断，最后回落缺省窗口；
 * - 其余能力沿用模式推断，发现元数据存在时覆盖对应字段。
 *
 * @param input 模型标识、发现元数据与已解析窗口
 * @returns 运行时能力对象
 */
export function buildIdeModelCapabilities(
  input: IdeModelCapabilitiesResolveInput,
): ThinkingPresenceCapabilities {
  // info 模式与已缓存发现元数据的推断结果
  const inferred = resolveModelCapabilities(
    input.modelId,
    input.vendorId,
    input.apiProtocol,
  );
  const discovered = input.discoveredMetadata;
  // info 视觉能力：显式开关 > 发现元数据 > 模式/缓存发现推断
  const supportsVision =
    input.visionOverride?.supportsVision === true
      ? true
      : (discovered?.supportsVision ?? inferred.supportsVision);
  return {
    ...inferred,
    contextWindow:
      input.contextWindowTokens ??
      discovered?.contextWindow ??
      inferred.contextWindow ??
      DEFAULT_IDE_CONTEXT_WINDOW_TOKENS,
    supportsTools: discovered?.supportsTools ?? inferred.supportsTools,
    supportsReasoning: discovered?.supportsReasoning ?? inferred.supportsReasoning,
    supportsVision,
    ...(discovered?.maxOutputTokens !== undefined
      ? { maxOutputTokens: discovered.maxOutputTokens }
      : {}),
  };
}
