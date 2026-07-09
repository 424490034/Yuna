// info Feature 贡献执行器
// info 将 collectFromFeatures 收集的 AiPlugin 贡献应用到实际的 AI 请求中
// info 通过 PluginManager 执行 configureContext + transformParams

import { PluginManager } from '../../aiHelper/aiCore/core/plugins/manager';
import type { AiPlugin, AiRequestContext } from '../../aiHelper/aiCore/core/plugins/types';
import type { FeatureContributions } from '../../aiHelper/ai/feature/collectFromFeatures';
import type { AiRuntimeStreamParams } from './types';
import { aiLogger } from '../../logger';

// info 执行 Feature 贡献的 plugins
// info 返回 transformParams 合并结果 + middleware 列表
export async function executeFeatureContributions(
  contributions: FeatureContributions,
  params: AiRuntimeStreamParams,
): Promise<{ transformedParams: Record<string, unknown>; middleware: unknown[] }> {
  if (contributions.modelAdapters.length === 0) {
    return { transformedParams: {}, middleware: [] };
  }

  const manager = new PluginManager<Record<string, unknown>, unknown>();

  // info 注册所有 Feature 贡献的 plugin
  for (const plugin of contributions.modelAdapters) {
    manager.use(plugin as AiPlugin<Record<string, unknown>, unknown>);
  }

  // info 构建当前请求的 AiRequestContext
  const context: AiRequestContext<Record<string, unknown>, unknown> = {
    providerId: 'yuan-platform',
    model: undefined,
    originalParams: params as unknown as Record<string, unknown>,
    metadata: {
      topicId: params.requestContext?.conversationId as string,
      callType: 'streamChat',
    },
    startTime: Date.now(),
    requestId: `feat-${Date.now()}`,
    recursiveCall: async () => ({}),
    isRecursiveCall: false,
    recursiveDepth: 0,
    maxRecursiveDepth: 10,
    extensions: new Map(),
  };

  // info 执行 configureContext（串行链）
  try {
    await manager.executeConfigureContext(context);
  } catch (err) {
    aiLogger.warn('[FeatureExecutor] configureContext 异常', err);
  }

  // info 执行 transformParams（串行链）
  let transformedParams: Record<string, unknown> = {};
  try {
    const result = await manager.executeTransformParams(
      params as unknown as Record<string, unknown>,
      context,
    );
    if (result && typeof result === 'object') {
      transformedParams = result;
    }
  } catch (err) {
    aiLogger.warn('[FeatureExecutor] transformParams 异常', err);
  }

  const middleware = (context.middlewares as unknown[]) || [];

  if (middleware.length > 0 || Object.keys(transformedParams).length > 0) {
    aiLogger.info(
      `[FeatureExecutor] 应用 ${contributions.modelAdapters.length} 个插件: ` +
      `${middleware.length} 个 middleware`,
    );
  }

  return { transformedParams, middleware };
}
