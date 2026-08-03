// info AskUserQuestion PreToolUse hook
// info 在 bypassPermissions 和 auto 模式下仍保留 askUserQuestion 拦截能力
// info 当前实现默认返回 proceed，后续可扩展为根据 toolName 判断是否需要 askUserQuestion

import type { IpcMainInvokeEvent } from 'electron';
import type { ClaudePermissionMode } from './normalizeClaudePermissionMode';
import type { PreToolUseHook, PreToolUseHookResult } from './types';

/**
 * 创建 AskUserQuestion 预处理 hook
 * 在 bypassPermissions 和 auto 模式下仍保留 askUserQuestion 拦截能力
 */
export function askUserPreToolHook(
  _event: IpcMainInvokeEvent,
  _permissionMode: ClaudePermissionMode,
): PreToolUseHook {
  return async (_payload) => {
    // 当前实现: 默认 proceed（返回 undefined 表示放行）
    // 后续可扩展为根据 toolName 判断是否需要 askUserQuestion
    return undefined as PreToolUseHookResult | undefined;
  };
}