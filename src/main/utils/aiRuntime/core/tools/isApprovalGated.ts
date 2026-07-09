// info isApprovalGated — 通用审批门禁
// info 封装 ToolPolicySnapshot 的审批检查，供 meta-tools（tool_invoke/tool_exec）
// info 在 SDK 外部执行工具时复用审批逻辑
// info 对齐 cherry-studio isApprovalGated.ts：新增异步 isToolApprovalGated 检查 Tool.needsApproval

import type { ModelMessage, Tool } from 'ai';

import { getGlobalPolicySnapshot } from '../toolAdapter';
import { aiLogger } from '../../../logger';

// info 审批检查结果
export interface ApprovalCheckResult {
  // info 是否需要审批
  needsApproval: boolean;
  // info 工具名称
  toolName: string;
  // info 判定原因
  reason: string;
}

// info 检查指定工具在给定输入下是否需要审批（同步版本，供 toolExec 复用）
// info 返回 needsApproval=true 表示调用方必须等待用户审批后才能执行
// info 返回 needsApproval=false 表示可以自动执行
export function isApprovalGated(
  toolName: string,
  input?: Record<string, unknown>,
): ApprovalCheckResult {
  // info 无策略快照 → fail-closed，默认需审批
  const snapshot = getGlobalPolicySnapshot();
  let result: ApprovalCheckResult;
  if (!snapshot) {
    result = {
      needsApproval: true,
      toolName,
      reason: 'no-policy-snapshot（fail-closed 默认需审批）',
    };
  } else {
    const access = snapshot.resolve(toolName, input);
    if (access.approval === 'auto') {
      result = {
        needsApproval: false,
        toolName,
        reason: 'policy-auto（策略允许自动执行）',
      };
    } else {
      result = {
        needsApproval: true,
        toolName,
        reason: `policy-${access.approval}（策略要求审批）`,
      };
    }
  }
  // info 接入 logApprovalCheck 做调试日志（疑问 1 修复：消除死代码导出）
  logApprovalCheck(toolName, result);
  return result;
}

// info 异步审批门禁 — 检查 Tool.needsApproval（对齐 cherry-studio）
// info 优先检查 tool.needsApproval：undefined→回退全局策略快照（fail-closed），boolean→原值，function→调用（抛错时 fail-closed 返回 true）
// info 注意：cherry-studio 在 undefined 时直接返回 false（放行），yuan-platform 此处有意分叉为 fail-closed
// info fail-closed 原则：坏策略绝不静默自动运行
export interface ToolApprovalContext {
  // info 工具注册名（用于策略快照查找，W-2 修复：取代 description 兜底）
  toolName: string;
  // info 工具调用入参
  input?: Record<string, unknown>;
  // info 工具调用 ID
  toolCallId?: string;
  // info 消息历史（对齐 SDK ToolExecutionOptions.messages 类型）
  messages?: ModelMessage[];
  // info experimental_context（保留扩展位）
  experimental_context?: unknown;
}

export async function isToolApprovalGated(
  tool: Tool,
  context: ToolApprovalContext,
): Promise<boolean> {
  const gate = tool.needsApproval;

  // info needsApproval 未定义 → 回退到全局策略快照
  // info W-2 修复：使用 context.toolName（由调用方显式传入注册名）做策略查找
  // info   取代旧实现用 String(tool.description) 兜底（description 是自然语言文本，无法匹配策略）
  if (gate === undefined) {
    const result = isApprovalGated(context.toolName, context.input);
    return result.needsApproval;
  }

  // info 布尔值 → 直接返回
  if (typeof gate === 'boolean') {
    return gate;
  }

  // info 函数 → 调用，抛错时 fail-closed 返回 true
  // info 对齐 cherry-studio isApprovalGated.ts:32 — 调用 (input, options) 双参数签名
  // info messages 已在 ToolApprovalContext 中类型化为 ModelMessage[]，无需断言
  try {
    return await gate(context.input, {
      toolCallId: context.toolCallId ?? '',
      messages: context.messages ?? [],
      experimental_context: context.experimental_context,
    });
  } catch (err) {
    aiLogger.warn(
      `[isToolApprovalGated] needsApproval 函数抛错，fail-closed 返回需审批: ${
        err instanceof Error ? err.message : String(err)
      }`,
    );
    return true;
  }
}

// info 记录审批检查结果（调试用）
export function logApprovalCheck(
  toolName: string,
  result: ApprovalCheckResult,
): void {
  aiLogger.info(
    `[isApprovalGated] tool=${toolName}, needsApproval=${result.needsApproval}, ` +
      `reason=${result.reason}`,
  );
}
