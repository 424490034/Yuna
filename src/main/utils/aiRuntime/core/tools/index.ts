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
import {
  addAutoApproveTool,
  removeAutoApproveTool,
  listAutoApproveTools,
} from './approvalPolicyStore';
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

// info isApprovalGated — 同步审批门禁（ToolPolicySnapshot，供 tool_invoke 等同步场景）
// info isToolApprovalGated — 异步审批门禁（检查 Tool.needsApproval）
export { isApprovalGated, isToolApprovalGated } from './isApprovalGated';
export type {
  ToolApprovalContext,
  ApprovalCheckResult,
} from './isApprovalGated';

// info F36 审批模块导出
export { ToolPolicySnapshot } from './ToolPolicySnapshot';
export { ToolApprovalRegistry } from './ToolApprovalRegistry';
export {
  continueConversation,
  buildContinueMessageFromDecision,
} from './continueConversation';
export type { ContinueConversationParams } from './continueConversation';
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
import { setApprovalRegistry } from '../../../../ipcRenderer/aiToolApproval';
import type {
  PermissionMode,
  ToolPolicyRule,
} from '../../../ai/tools/_shared/approvalTypes';

// info F36 审批模块单例
let policySnapshotInstance: ToolPolicySnapshot | null = null;
let approvalRegistryInstance: ToolApprovalRegistry | null = null;

// info 获取 ToolPolicySnapshot 单例
export function getPolicySnapshot(): ToolPolicySnapshot {
  if (!policySnapshotInstance) {
    // info 加载持久化的始终允许工具（用户曾选择"始终允许"），合并进默认规则
    // info 使审批策略跨进程生命周期生效（进程重启后仍自动批准）
    const autoApproveRules: ToolPolicyRule[] = listAutoApproveTools().map((toolName) => ({
      toolName,
      approval: 'auto',
    }));
    // info 默认 plan 模式：写入黑名单策略，仅写入/危险工具需审批，只读与未知工具自动放行
    policySnapshotInstance = new ToolPolicySnapshot(autoApproveRules, 'plan');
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

// info 持久化始终允许工具（用户选择"始终允许"后调用）
// info 同时更新运行时快照与持久化存储，跨进程生命周期生效
export function persistAutoApproveTool(toolName: string): void {
  if (!toolName) return;
  addAutoApproveTool(toolName);
  const snapshot = getPolicySnapshot();
  snapshot.updateRules([
    ...snapshot.getRules(),
    { toolName, approval: 'auto' },
  ]);
}

// info 移除持久化的始终允许工具
export function removePersistedAutoApproveTool(toolName: string): void {
  if (!toolName) return;
  removeAutoApproveTool(toolName);
  const snapshot = getPolicySnapshot();
  snapshot.updateRules(
    snapshot.getRules().filter((rule) => rule.toolName !== toolName),
  );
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
