// info Feature 集成管线
// info 在 AiRuntimeCore.streamChat 中插入：构建 RequestScope → 过滤 Feature → 收集贡献
// info 完全复用 aiHelper/ai/feature/ 现有 15 个 Feature 实现

import { INTERNAL_FEATURES } from '../../aiHelper/ai/feature';
import { collectFromFeatures } from '../../aiHelper/ai/feature/collectFromFeatures';
import type { RequestFeature } from '../../aiHelper/ai/feature/RequestFeature';
import type { FeatureContributions } from '../../aiHelper/ai/feature/collectFromFeatures';
import { resolveCapabilities } from '../../aiHelper/ai/feature/resolveCapabilities';
import type { RequestScope, ModelCapabilities } from '../../aiHelper/ai/feature/scope';
import type { AIAssistantRuntimeConfig, AiRuntimeStreamParams } from './types';
import { getFeatureSettings } from './featureSettings';
import { getToolRegistry } from './tools';
import type { ToolFilter } from './tools/types';
import { aiLogger } from '../../logger';

// info Feature 集成管线结果
export interface FeatureIntegrationResult {
  // info 适用的 Feature 列表（用于日志和调试）
  applicableFeatures: RequestFeature[];
  // info 收集到的贡献
  contributions: FeatureContributions;
}

// info 收集 MCP 工具 ID（从 ToolRegistry 的 mcp:* 命名空间）
function collectMcpToolIds(): Set<string> {
  const ids = new Set<string>();
  try {
    const registry = getToolRegistry();
    const filter: ToolFilter = { namespace: 'mcp:' };
    const namespaceMap = registry.getByNamespace(filter);
    for (const [, entries] of namespaceMap) {
      for (const entry of entries) {
        ids.add(entry.name);
      }
    }
  } catch {
    // info registry 未初始化时不阻塞
  }
  return ids;
}

// info 构建 RequestScope（适配当前 AIAssistantRuntimeConfig 结构）
export function buildRequestScope(
  runtimeConfig: AIAssistantRuntimeConfig,
  request: AiRuntimeStreamParams,
): RequestScope {
  // info 从 compatContext 提取 provider/model 信息（若可用）
  const compatCtx = runtimeConfig.compatContext as Record<string, unknown> | undefined;
  const model = (compatCtx?.model as Record<string, unknown>) || {};
  const provider = (compatCtx?.provider as Record<string, unknown>) || {};

  const capabilities = resolveCapabilities({
    model,
    provider,
    assistant: undefined,
  });

  const mcpToolIds = collectMcpToolIds();

  return {
    request: request as unknown as Record<string, unknown>,
    signal: request.abortSignal,
    model,
    provider,
    assistant: undefined,
    capabilities: capabilities as ModelCapabilities,
    sdkConfig: {
      providerId: runtimeConfig.providerKey || '',
      providerSettings: runtimeConfig.headers || {},
      modelId: runtimeConfig.modelId || '',
    },
    endpointType: undefined,
    aiSdkProviderId: runtimeConfig.vendorId as RequestScope['aiSdkProviderId'],
    mcpToolIds,
  };
}

// info 过滤适用的 Feature
export function filterApplicableFeatures(scope: RequestScope): RequestFeature[] {
  const settings = getFeatureSettings();
  const applicable: RequestFeature[] = [];

  for (const feature of INTERNAL_FEATURES) {
    if (settings.disableAll) continue;

    const featureSetting = settings.features[feature.name];
    if (featureSetting?.enabled === false) continue;

    if (feature.applies) {
      try {
        if (!feature.applies(scope)) continue;
      } catch (error) {
        aiLogger.warn(`[Feature] ${feature.name}.applies 异常，跳过`, error);
        continue;
      }
    }

    applicable.push(feature);
  }

  return applicable;
}

// info 收集 Feature 贡献（委托给已实现的 collectFromFeatures）
export function collectContributions(
  scope: RequestScope,
  features: readonly RequestFeature[],
): FeatureContributions {
  return collectFromFeatures(scope, features);
}

// info Feature 集成管线（streamChat 调用入口）
export function runFeatureIntegration(
  runtimeConfig: AIAssistantRuntimeConfig,
  request: AiRuntimeStreamParams,
): FeatureIntegrationResult {
  const scope = buildRequestScope(runtimeConfig, request);
  const applicableFeatures = filterApplicableFeatures(scope);
  const contributions = collectContributions(scope, applicableFeatures);

  aiLogger.info(
    `[Feature] 活跃 Feature: ${applicableFeatures.map((f) => f.name).join(', ') || '无'}`,
  );

  return { applicableFeatures, contributions };
}
