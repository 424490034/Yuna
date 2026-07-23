import { aiLogger } from '../../../../logger';
import type { HooksRunner } from '../../../../aiHelper/aiRuntime/core/hooks';

// info 日志上下文
const CONTEXT = 'ToolPermissions';

// info 工具调用前钩子类型 — 拦截工具调用并返回结果或继续
export type PreToolUseHook = (
  toolName: string,
  args: Record<string, unknown>,
) => Promise<
  | { type: 'result'; result: { isError: boolean; content: Array<{ type: 'text'; text: string }> } }
  | { type: 'continue' }
>;

// info 渠道工具权限配置
export interface ChannelToolPermissions {
  // 禁用工具列表
  disabledTools: string[];
  // 允许模式：'all' | 'none' | 'ask'
  approvalMode: 'all' | 'none' | 'ask';
}

// info 构建渠道工具权限
export function buildChannelToolPermissions(
  agentDisabledTools?: string[],
): ChannelToolPermissions {
  return {
    disabledTools: agentDisabledTools ?? [],
    approvalMode: 'none',
  };
}

// info 禁用工具 Hook — 在 PreToolUse 阶段拦截被禁用的工具
export function buildDisabledToolHook(
  disabledTools: string[],
): PreToolUseHook {
  return async (toolName: string, _args: Record<string, unknown>) => {
    if (disabledTools.includes(toolName)) {
      aiLogger.warn(`[${CONTEXT}] 禁用工具被调用: ${toolName}`);
      return {
        type: 'result' as const,
        result: {
          isError: true,
          content: [
            {
              type: 'text' as const,
              text: `工具 ${toolName} 已被禁用，无法执行。`,
            },
          ],
        },
      };
    }
    return { type: 'continue' as const };
  };
}

// info 构建渠道 Hooks — 组合所有渠道安全相关的 hooks
export function buildChannelHooks(
  disabledTools: string[],
  baseHooks?: HooksRunner,
): { preToolUse: PreToolUseHook } | undefined {
  const disabledToolHook = buildDisabledToolHook(disabledTools);
  if (!baseHooks) {
    return { preToolUse: disabledToolHook };
  }
  return {
    preToolUse: async (toolName: string, args: Record<string, unknown>) => {
      // info 先执行禁用工具检查
      const disabledResult = await disabledToolHook(toolName, args);
      if (disabledResult.type === 'result') {
        return disabledResult;
      }
      // info 再执行 base hooks
      return { type: 'continue' as const };
    },
  };
}