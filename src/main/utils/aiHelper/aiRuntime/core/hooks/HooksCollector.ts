// info HooksCollector — 从 FeatureRegistry 收集 hooks 并构建 HooksRunner + TokenObserver
// info F14 + F13 对接：整合 Feature 贡献的 hooks 和 Token 观察器

import { FeatureRegistry } from '../../../ai/feature/FeatureRegistry';
import { collectFromFeatures } from '../../../ai/feature/collectFromFeatures';
import { HooksRunner } from './HooksRunner';
import { TokenObserver } from './TokenObserver';

import type { RequestScope } from '../../../ai/feature/scope';
import type { AgentLoopHooks, TokenUsage } from '../../../ai/feature/types';
import type { RequestFeature } from '../../../ai/feature/RequestFeature';

// info HooksCollector 收集结果
export interface CollectedHooks {
  // info 合并后的 HooksRunner（包含所有 Feature 贡献的 hooks + TokenObserver）
  runner: HooksRunner;
  // info Token 观察器（独立引用，用于获取累积统计、reset 等）
  tokenObserver: TokenObserver;
}

// info HooksCollector 配置
export interface HooksCollectorConfig {
  // info Token 变化回调（推送到渲染进程）
  onTokenUsage?: (usage: TokenUsage) => void;
  // info 额外的 Agent 级 hooks（在 Feature hooks 之后执行）
  extraHooks?: Array<Partial<AgentLoopHooks>>;
}

// info 从 FeatureRegistry 收集 hooks
// info 流程：FeatureRegistry → collectFromFeatures → 合并 hooks → 注入 TokenObserver → 构建 HooksRunner
export function collectHooks(
  scope: RequestScope,
  registry: FeatureRegistry,
  config?: HooksCollectorConfig
): CollectedHooks {
  // info 创建 Token 观察器
  const tokenObserver = new TokenObserver(config?.onTokenUsage);

  // info 获取所有 Feature
  const features = registry.getApplicable(scope);

  // info 从 Feature 收集贡献
  const contributions = collectFromFeatures(scope, features);

  // info 组装 hook 片段：
  // info 1. Feature 贡献的 hooks（Feature 级，优先执行）
  // info 2. TokenObserver 的 hooks（内置，自动 Token 统计）
  // info 3. 额外的 Agent 级 hooks（最后执行）
  const hookParts: Array<Partial<AgentLoopHooks>> = [
    ...contributions.hookParts,
    tokenObserver.toHooks(),
    ...(config?.extraHooks ?? [])
  ];

  // info 构建 HooksRunner
  const runner = new HooksRunner(hookParts);

  return { runner, tokenObserver };
}

// info 从 Feature 列表直接收集 hooks（用于测试和简单场景）
export function collectHooksFromFeatures(
  scope: RequestScope,
  features: readonly RequestFeature[],
  config?: HooksCollectorConfig
): CollectedHooks {
  // info 创建 Token 观察器
  const tokenObserver = new TokenObserver(config?.onTokenUsage);

  // info 从 Feature 收集贡献
  const contributions = collectFromFeatures(scope, features);

  // info 组装 hook 片段
  const hookParts: Array<Partial<AgentLoopHooks>> = [
    ...contributions.hookParts,
    tokenObserver.toHooks(),
    ...(config?.extraHooks ?? [])
  ];

  // info 构建 HooksRunner
  const runner = new HooksRunner(hookParts);

  return { runner, tokenObserver };
}
