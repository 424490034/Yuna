// info Feature 贡献收集器
// info  src/main/ai/runtime/aiSdk/params/collectFromFeatures.ts
// info 遍历所有 Feature、检查 applies 门控、收集 modelAdapters / hooks / stopConditions
// info 错误隔离：单个 Feature 出错不影响其他 Feature 和请求
// info 第四轮同步 A7：新增 stopConditions 收集（contributeStopConditions）

import type { AiPlugin } from '../../aiCore/core/plugins/types';
import type { StopCondition, ToolSet } from 'ai';

import type { AgentLoopHooks } from './types';
import type { RequestFeature } from './RequestFeature';
import type { RequestScope } from './scope';

// info 日志记录器（使用 console 作为降级方案）
const logger = {
  warn: (message: string, error?: unknown): void => {
    console.warn(
      `[collectFromFeatures] ${message}`,
      error instanceof Error ? error.message : String(error ?? ''),
    );
  },
};

// info Feature 贡献汇总
export interface FeatureContributions {
  // info 所有活跃 Feature 贡献的模型适配器插件
  modelAdapters: AiPlugin[];
  // info 所有活跃 Feature 贡献的钩子片段
  hookParts: Array<Partial<AgentLoopHooks>>;
  // info 所有活跃 Feature 贡献的循环停止条件
  // info 第四轮同步 A7：OR 合并到 AgentOptions.stopWhen
  stopConditions: StopCondition<ToolSet>[];
}

// info 从 Feature 列表中收集贡献
// info 遍历 features，检查 applies 门控，收集 modelAdapters / hooks / stopConditions
export function collectFromFeatures(
  scope: RequestScope,
  features: readonly RequestFeature[],
): FeatureContributions {
  const out: FeatureContributions = {
    modelAdapters: [],
    hookParts: [],
    stopConditions: [],
  };

  for (const feature of features) {
    if (!shouldRun(feature, scope)) continue;

    const modelAdapters = invokeContribution(
      feature,
      'contributeModelAdapters',
      scope,
    );
    if (modelAdapters) out.modelAdapters.push(...modelAdapters);

    const hooks = invokeContribution(feature, 'contributeHooks', scope);
    if (hooks) out.hookParts.push(hooks);

    // info A7：收集停止条件贡献
    const stopConditions = invokeContribution(
      feature,
      'contributeStopConditions',
      scope,
    );
    if (stopConditions) out.stopConditions.push(...stopConditions);
  }

  return out;
}

// info 判断 Feature 是否应在此请求中激活
function shouldRun(feature: RequestFeature, scope: RequestScope): boolean {
  if (!feature.applies) return true;
  try {
    return feature.applies(scope);
  } catch (error) {
    logger.warn(`feature ${feature.name}.applies 抛出异常；视为不适用`, error);
    return false;
  }
}

// info 贡献方法类型
// info A7：新增 'contributeStopConditions'
type ContributionMethod =
  'contributeModelAdapters' | 'contributeHooks' | 'contributeStopConditions';

// info 安全调用 Feature 贡献方法
// info 错误被捕获并记录，其他 Feature 继续执行
function invokeContribution<M extends ContributionMethod>(
  feature: RequestFeature,
  method: M,
  scope: RequestScope,
): ReturnType<NonNullable<RequestFeature[M]>> | undefined {
  const fn = feature[method] as
    | ((scope: RequestScope) => ReturnType<NonNullable<RequestFeature[M]>>)
    | undefined;
  if (!fn) return undefined;
  try {
    return fn.call(feature, scope);
  } catch (error) {
    logger.warn(
      `feature ${feature.name}.${method} 抛出异常；跳过此贡献`,
      error,
    );
    return undefined;
  }
}
