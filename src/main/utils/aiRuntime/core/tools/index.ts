// info 工具注册中心模块 — 公共导出
export type {
  ToolApplyScope,
  ToolEntry,
  ToolFilter,
  DeferContext,
  ToolSetBuildParams,
  BuiltinToolContext,
} from './types';

// info 导入内部使用的模块
import { ToolRegistry } from './ToolRegistry';
import { registerBuiltinTools } from './builtins/index';
import { registerLegacyTools } from './registerLegacyTools';
export { ToolRegistry } from './ToolRegistry';
export { registerBuiltinTools } from './builtins/index';
export { registerLegacyTools } from './registerLegacyTools';

export {
  createWebSearchToolEntry,
  createWebFetchToolEntry,
} from './builtins/WebSearchTool';

export { createKbListToolEntry, createKbTreeToolEntry } from './builtins/KnowledgeListTool';
export { createAskUserQuestionToolEntry } from './builtins/AskUserQuestionTool';

export { shouldDefer } from './exposition/shouldDefer';
export { applyDeferExposition } from './exposition/applyDeferExposition';
export type { ApplyDeferExpositionResult } from './exposition/applyDeferExposition';

// info meta-tools 工厂导出（per-request 注入，不全局注册）
export {
  createToolSearchTool,
  TOOL_SEARCH_TOOL_NAME,
  createToolInspectTool,
  TOOL_INSPECT_TOOL_NAME,
  createToolInvokeTool,
  TOOL_INVOKE_TOOL_NAME,
  createToolExecEntry,
  TOOL_EXEC_TOOL_NAME,
  createMetaTools,
  META_TOOL_NAMES,
} from './meta';

// info isToolApprovalGated — 异步审批门禁（检查 Tool.needsApproval）
export { isToolApprovalGated } from './isApprovalGated';
export type { ToolApprovalContext } from './isApprovalGated';

// info F36 审批模块导出
export { ToolPolicySnapshot } from './ToolPolicySnapshot';
export { ToolApprovalRegistry } from './ToolApprovalRegistry';
export { applyApprovalDecisions } from './applyApprovalDecisions';
export {
  continueConversation,
  buildContinueMessageFromDecision,
} from './continueConversation';
export type { ContinueConversationParams } from './continueConversation';
export { getPendingApprovalTracker } from './PendingApprovalTracker';
export type { PendingApprovalEntry } from './PendingApprovalTracker';
export { handleStreamCompletion } from './approvalCompletionHandler';
export type { StreamCompletionResult } from './approvalCompletionHandler';
export { consumeStream } from './streamConsumer';
export type {
  ConsumeStreamOptions,
  ConsumeStreamResult,
} from './streamConsumer';

import { ToolPolicySnapshot } from './ToolPolicySnapshot';
import { ToolApprovalRegistry } from './ToolApprovalRegistry';
import { setGlobalPolicySnapshot } from '../toolAdapter';
import {
  setApprovalRegistry,
  setContinueConversationHandler,
} from '../../../../ipcRenderer/aiToolApproval';
import type {
  PermissionMode,
  ToolPolicyRule,
  ToolApprovalRespondPayload,
} from '../../../ai/tools/_shared/approvalTypes';
import type { AnyAgentTool } from '../../../ai/tools/_shared/toolTypes';
import { continueConversation } from './continueConversation';
import { createToolAdapter } from '../toolAdapter';
import { aiLogger } from '../../../logger';

// info 默认策略规则（空，所有工具默认需审批）
const DEFAULT_RULES: ToolPolicyRule[] = [];

// info F36 审批模块单例
let policySnapshotInstance: ToolPolicySnapshot | null = null;
let approvalRegistryInstance: ToolApprovalRegistry | null = null;

// info 获取 ToolPolicySnapshot 单例
export function getPolicySnapshot(): ToolPolicySnapshot {
  if (!policySnapshotInstance) {
    policySnapshotInstance = new ToolPolicySnapshot(
      DEFAULT_RULES,
      'plan',
    );
    // info 注入到 toolAdapter 供 needsApproval 回调使用
    setGlobalPolicySnapshot(policySnapshotInstance);
  }
  return policySnapshotInstance;
}

// info 获取 ToolApprovalRegistry 单例
export function getApprovalRegistry(): ToolApprovalRegistry {
  if (!approvalRegistryInstance) {
    approvalRegistryInstance = new ToolApprovalRegistry();
    // info 注入到 IPC handler 供 dispatch 路径使用
    setApprovalRegistry(approvalRegistryInstance);
    // info 注入 continue-conversation handler 供非终端场景（Edge/Wallpaper/Desktop）使用
    // info 使用懒加载避免循环依赖
    setContinueConversationHandler(
      async (payload: ToolApprovalRespondPayload) => {
        if (!payload.topicId) return;
        aiLogger.info(
          `[continueConversationHandler] 恢复对话: topicId=${payload.topicId}, anchorId=${payload.anchorId}`,
        );

        try {
          // info 根据 topicId 前缀判断 Feature 类型并获取对应 Agent
          let featureType = 'edge';
          if (payload.topicId.startsWith('wallpaper-')) {
            featureType = 'wallpaper';
          } else if (payload.topicId.startsWith('desktop-')) {
            featureType = 'desktop';
          }

          // info 懒加载各 Feature Agent 模块，避免循环依赖
          let agent: {
            getSystemPrompt(): Promise<string>;
            getTools(): AnyAgentTool[];
          };
          if (featureType === 'wallpaper') {
            const { getWallpaperAiAgent } =
              await import('../../agents/WallpaperAiAgent');
            agent = getWallpaperAiAgent();
          } else if (featureType === 'desktop') {
            const { getDesktopAiAgent } =
              await import('../../agents/DesktopAiAgent');
            agent = getDesktopAiAgent();
          } else {
            const { getEdgeAiAgent } = await import('../../agents/EdgeAiAgent');
            agent = getEdgeAiAgent();
          }

          const systemPrompt = await agent.getSystemPrompt();
          const rawTools = agent.getTools() as AnyAgentTool[];
          // info a6: 注入 conversationId，使 needsApproval 会话级审批缓存对后续同工具调用生效
          // info 避免恢复对话后模型再次调用同工具时重复弹审批
          const tools = createToolAdapter(
            rawTools,
            undefined,
            undefined,
            payload.topicId,
          );

          await continueConversation({
            topicId: payload.topicId,
            executionId: payload.anchorId ?? 'default',
            decisions: [
              {
                approvalId: payload.approvalId,
                approved: payload.approved,
                reason: payload.reason,
                updatedInput: payload.updatedInput,
                // info a6: 透传工具名与入参，供 continue-conversation 主动执行工具
                toolName: payload.toolName,
                toolArgs: payload.toolArgs,
              },
            ],
            tools,
            rawTools,
            systemPrompt,
          });
        } catch (error) {
          aiLogger.error(
            `[continueConversationHandler] 恢复对话失败: ${error instanceof Error ? error.message : String(error)}`,
          );
        }
      },
    );
  }
  return approvalRegistryInstance;
}

// info 更新全局审批策略（运行时动态修改）
export function updateApprovalPolicy(
  mode: PermissionMode,
  rules: ToolPolicyRule[],
): void {
  const snapshot = getPolicySnapshot();
  snapshot.updateRules(rules);
  // info 重新创建快照以应用新模式
  policySnapshotInstance = new ToolPolicySnapshot(rules, mode);
  setGlobalPolicySnapshot(policySnapshotInstance);
}

// info ToolRegistry 进程级单例
let toolRegistryInstance: ToolRegistry | null = null;

// info 获取 ToolRegistry 单例
// info 首次调用时自动创建实例并注册内置工具
// info 同时触发 policySnapshot 和 approvalRegistry 初始化（确保 needsApproval 回调能拿到非 null 的全局快照）
// info 否则 needsApproval 会因 globalPolicySnapshot === null 走 fail-closed，每次工具调用都需审批
export function getToolRegistry(): ToolRegistry {
  if (!toolRegistryInstance) {
    toolRegistryInstance = new ToolRegistry();
    // info 注册内置工具
    registerBuiltinTools(toolRegistryInstance);
    // info 注册旧工具（defer: always，通过 meta-tools 按需发现）
    registerLegacyTools(toolRegistryInstance);
    // info 触发 policySnapshot 初始化（注入到 toolAdapter 的 globalPolicySnapshot）
    getPolicySnapshot();
    // info 触发 approvalRegistry 初始化（注入到 IPC handler 的 dispatch 路径）
    getApprovalRegistry();
  }
  return toolRegistryInstance;
}

// info 重置 ToolRegistry 单例（用于测试）
export function resetToolRegistry(): void {
  toolRegistryInstance = null;
}

// info 重置 F36 审批模块单例（用于测试）
export function resetApprovalModules(): void {
  policySnapshotInstance = null;
  approvalRegistryInstance = null;
}
