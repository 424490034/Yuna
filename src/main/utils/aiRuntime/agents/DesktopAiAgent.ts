// info Desktop FeatureAgent — 桌面管理 AI 助手
// info 使用通用 createFeatureAgent 工厂，仅注入 Desktop 特化的 prompt / tools

import type { FeatureAgent, FeatureAgentConfig } from './shared/featureAgent';
import { createFeatureAgent } from './createFeatureAgent';
import { createSingleton } from './shared/singleton';
import { DEFAULT_SESSION_CONFIG } from './shared/featureAgent';
import { buildDesktopSystemPrompt } from './desktop/desktopPrompt';
import { getDesktopAiTools } from './desktop/desktopTools';
import { getSubagentRegistry } from './subagents/SubagentRegistry';

// info Desktop FeatureAgent 配置
const desktopConfig: FeatureAgentConfig = {
  featureType: 'desktop',
  maxSteps: 5,
  buildSystemPrompt: () => buildDesktopSystemPrompt(),
  getTools: () => getDesktopAiTools(),
  buildUserMessage: (params) => params.message,
  sessionConfig: DEFAULT_SESSION_CONFIG,
  // info F38 子智能体调用上下文（desktop 主 Agent 可调用的子智能体）
  subagentAccess: {
    callerAgentType: 'desktop',
    resolveCallableSubagents: () => getSubagentRegistry().resolveCallableSubagents(),
  },
};

// info 创建 DesktopAiAgent
export function createDesktopAiAgent(): FeatureAgent {
  return createFeatureAgent(desktopConfig);
}

// info 全局单例
const desktopAiAgentSingleton = createSingleton(
  createDesktopAiAgent,
  (agent) => agent.clearAllSessions(),
);

export function getDesktopAiAgent(): FeatureAgent {
  return desktopAiAgentSingleton.get();
}

export function resetDesktopAiAgent(): void {
  desktopAiAgentSingleton.reset();
}
