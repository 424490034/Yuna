// info askUserPreToolHook — claude-code PreToolUse 交互式提问拦截
// info 背景:bypassPermissions/auto 模式下 canUseTool 恒放行,且无 TTY 环境无法真正弹窗提问,
// info 此时 AskUserQuestion 执行必失败。本 hook 在该类模式下显式拒绝 AskUserQuestion,
// info 让模型改为在回复中直接向用户提问;其余模式放行,交由 canUseTool/审批系统处理。

import type { IpcMainInvokeEvent } from 'electron';
import type { PreToolUseHook, PreToolUseHookResult } from './types';
import type { ClaudePermissionMode } from './normalizeClaudePermissionMode';

// info 需要拒绝 AskUserQuestion 的权限模式（canUseTool 恒放行、无交互弹窗的自动化模式）
const INTERACTIVE_QUESTION_DENY_MODES = new Set<ClaudePermissionMode>([
  'bypassPermissions',
  'auto',
]);

// info 创建 AskUserQuestion 拦截 hook
export function askUserPreToolHook(
  _event: IpcMainInvokeEvent,
  permissionMode: ClaudePermissionMode,
): PreToolUseHook {
  // info 自动化模式下拒绝交互式提问;其余模式放行(由审批系统弹窗处理)
  const denyInteractiveQuestion = INTERACTIVE_QUESTION_DENY_MODES.has(
    permissionMode,
  );
  return async (payload) => {
    if (
      denyInteractiveQuestion &&
      payload.toolName === 'AskUserQuestion'
    ) {
      return {
        continue: false,
        hookSpecificOutput: {
          hookEventName: 'PreToolUse',
          permissionDecision: 'deny' as const,
          permissionDecisionReason:
            '当前为自动化权限模式(bypassPermissions/auto),无法弹出交互式提问。' +
            '请在回复正文中直接向用户提问,或切换到需要审批的权限模式。',
        },
      };
    }
    return undefined as PreToolUseHookResult | undefined;
  };
}
