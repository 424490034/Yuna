// info Claude Code 会话 reconcile 触发链
// info 当 agent 配置变更时，通过此模块通知运行时重新加载权限模式
// info 当前实现为占位，后续通过 SDK 的 query.setPermissionMode() 实现实际 reconcile

import { normalizeClaudePermissionMode, type ClaudePermissionMode } from './normalizeClaudePermissionMode';

/**
 * 触发 Claude Code 会话的 reconcile 流程
 * 当 agent 配置变更时，通过此函数通知运行时重新加载权限模式
 */
export function triggerReconcile(
  sessionId: string,
  permissionMode: ClaudePermissionMode,
): void {
  const normalized = normalizeClaudePermissionMode(permissionMode);
  // 当前实现: 仅做日志记录
  // 后续通过 SDK 的 query.setPermissionMode() 实现实际 reconcile
  // eslint-disable-next-line no-console
  console.log(`[reconcile] session=${sessionId} permissionMode=${normalized}`);
}