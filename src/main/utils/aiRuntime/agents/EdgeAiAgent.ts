// info EdgeAiAgent（refactor-edge-agent-shared-base 配置化模式）
// info chat() 走共享 createFeatureAgent 默认实现（历史卫生/审批续轮/压缩/自动命名全部继承共享层）
// info 页面观察：buildUserMessage 无法异步取观察（同步签名），改为 prepareStepHook 首轮注入（steps 为空时）
// info 写操作后懒刷新：prepareStepHook 检测上一步为写操作工具时刷新完整观察

import { loadOpenClawSkills } from '../core/skillLoader';
import {
  filterSkillsByFeature,
} from './edge/types';
import type { FeatureAgent, FeatureAgentConfig } from './shared/featureAgent';
import { createFeatureAgent } from './createFeatureAgent';
import { createSingleton } from './shared/singleton';
import {
  EDGE_PLAYWRIGHT_MAX_STEPS,
} from './edge/edgePlaywright/edgePrepareStep';
import { buildEdgePlaywrightSystemPrompt } from './edge/edgePlaywright/promptTemplates';
import {
  configureEdgePlaywrightInfra,
  getEdgePlaywrightService,
  grantAgentAudience,
} from './edge/edgePlaywright/edgePlaywrightWire';
import { createEdgeBrowserTools } from './edge/edgePlaywright/tools';
import { createSpawnSubagentTool } from '../../../ai/tools/builtins/SpawnSubagentTool';
import { getSubagentRegistry } from './subagents/SubagentRegistry';
import {
  createEdgePrepareStepHook,
} from './edge/edgePlaywright/edgePrepareStep';
import { getRequestContextValue } from '../core/requestContext';

// info 从请求上下文读取真实会话 ID（工具执行期由 streamChat 的 runWithRequestContext 注入）
// info 修复 getTools 硬编码 'default' 导致 Page "default" not found 的工具执行断链
function getContextConversationId(): string {
  const value = getRequestContextValue<string>('conversationId');
  return typeof value === 'string' && value.length > 0 ? value : 'default';
}

// info 从请求上下文读取真实标签页视图 ID（Edge 特有，prepareStep 观察与工具执行共用目标视图）
function getContextTabId(): string {
  const value = getRequestContextValue<string>('tabId');
  return typeof value === 'string' && value.length > 0
    ? value
    : getContextConversationId();
}

// info 创建 EdgeAI FeatureAgent（共享循环配置模式）
// info chat() 不再覆盖 —— 对齐 TerminalAiAgent/WallpaperAiAgent 的配置化调用底层
export function createEdgeAiAgent(): FeatureAgent {
  // info F38 spawn_subagent 工具：供主循环外的通用工具发现路径（子智能体继承/MCP 注入）使用
  const spawnTool = createSpawnSubagentTool({
    callerAgentType: 'edge',
    resourceId: 'default-user',
    conversationId: 'default',
    modelRef: null,
  });

  const edgeConfig: FeatureAgentConfig = {
    featureType: 'edge',
    maxSteps: EDGE_PLAYWRIGHT_MAX_STEPS,
    buildSystemPrompt: async (params?: Record<string, unknown>) => {
      const tabUrl = params?.tabUrl as string | undefined;
      return buildEdgePlaywrightSystemPrompt(tabUrl);
    },
    // info 工具发现路径返回 10 工具（默认会话实例化）+ spawn_subagent
    // info conversationId/viewId 在工具 execute 时经 requestContext(ALS) 读取真实值，
    // info 修复迁移后硬编码 'default' 导致会话组与 audience 授予的 tab 不匹配（Page not found）
    getTools: () => [
      ...createEdgeBrowserTools({
        service: getEdgePlaywrightService(),
        getConversationId: getContextConversationId,
        getActiveViewId: getContextTabId,
      }),
      spawnTool,
    ],
    getAvailableSkills: async () => {
      const skills = await loadOpenClawSkills();
      return filterSkillsByFeature(skills, 'edge');
    },
    // info Edge 用户消息：由 prepareStepHook 首轮注入观察（buildUserMessage 为同步签名，无法异步取观察）
    // info 此处仅透传原始用户消息（kb/引用上下文由共享层追加）
    buildUserMessage: (params) => params.message,
    // info Edge 每步钩子：首轮注入页面观察 + 元素上下文；写操作后下一步懒刷新观察
    prepareStepHook: (chatParams) =>
      createEdgePrepareStepHook(chatParams),
    // info F38 子智能体调用上下文（edge 主 Agent 可调用的子智能体）
    subagentAccess: {
      callerAgentType: 'edge',
      resolveCallableSubagents: () => getSubagentRegistry().resolveCallableSubagents(),
    },
  };

  // info 使用共享工厂构建 FeatureAgent（chat 为共享实现，不再覆盖）
  return createFeatureAgent(edgeConfig);
}

// info Edge 会话前的 Playwright 内核装配 + agent audience 授予
// info 路由层 chat 请求进入前调用（会话隔离：仅授权本会话所属标签页，不越权访问其他标签页）
export function prepareEdgeChatInfra(
  conversationId: string,
  tabId?: string,
): void {
  configureEdgePlaywrightInfra();
  grantAgentAudience(conversationId, tabId ? [tabId] : undefined);
}

// info 全局单例
const edgeAiAgentSingleton = createSingleton(
  createEdgeAiAgent,
);

export function getEdgeAiAgent(): FeatureAgent {
  return edgeAiAgentSingleton.get();
}

export function resetEdgeAiAgent(): void {
  edgeAiAgentSingleton.reset();
}
