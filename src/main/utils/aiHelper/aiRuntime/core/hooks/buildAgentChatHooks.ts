// info buildAgentChatHooks — 为 FeatureAgent 构建 hooks 的工具函数
// info F14 阶段 8-10：从 FeatureRegistry 收集 hooks + 创建 TokenObserver + 构建 HooksRunner

import { getFeatureRegistry } from '../../../ai/feature/FeatureRegistry';
import { collectFromFeatures } from '../../../ai/feature/collectFromFeatures';
import { HooksRunner } from './HooksRunner';
import { TokenObserver } from './TokenObserver';

import type { RequestScope } from '../../../ai/feature/scope';
import type { CollectedHooks } from './HooksCollector';
import type { TokenUsage } from '../../../ai/feature/types';

// info buildAgentChatHooks 配置
export interface AgentChatHooksConfig {
  // info Token 变化回调（推送到渲染进程）
  onTokenUsage?: (usage: TokenUsage) => void;
}

// info 构建 Agent 对话 hooks
// info 流程：创建 TokenObserver → 从 FeatureRegistry 收集 hooks → 合并 → 返回 HooksRunner
export function buildAgentChatHooks(
  scope: RequestScope,
  config?: AgentChatHooksConfig,
): CollectedHooks & { runner: HooksRunner } {
  // info 创建 Token 观察器
  const tokenObserver = new TokenObserver(config?.onTokenUsage);

  // info 获取 FeatureRegistry 单例
  const registry = getFeatureRegistry();

  // info 收集适用的 Feature
  const features = registry.getApplicable(scope);

  // info 从 Feature 收集 hooks
  const contributions = collectFromFeatures(scope, features);

  // info 组装 hookParts：Feature hooks → TokenObserver
  const hookParts = [
    ...contributions.hookParts,
    tokenObserver.toHooks(),
  ];

  // info 构建 HooksRunner
  const runner = new HooksRunner(hookParts);

  return { runner, tokenObserver };
}

// info 构建最小助手作用域 — 用于 FeatureAgent 内部快速构建
export function createAssistantScope(assistantId: string): RequestScope {
  return {
    request: {},
    signal: undefined,
    model: { id: '' },
    provider: { id: '' },
    assistant: { id: assistantId },
    capabilities: undefined,
    sdkConfig: { providerId: '', providerSettings: {}, modelId: '' },
    endpointType: undefined,
    aiSdkProviderId: '',
    mcpToolIds: new Set(),
  };
}
