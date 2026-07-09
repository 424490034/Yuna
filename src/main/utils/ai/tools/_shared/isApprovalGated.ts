// info MCP 审批门控 — 判断 MCP 工具是否需要审批
// info 基于 ToolPolicySnapshot 决策，fail-closed 安全策略

import type { ToolPolicySnapshot } from '../../../aiRuntime/core/tools/ToolPolicySnapshot';

// info 审批门控选项
export interface ApprovalGateOptions {
  // info 工具输入参数
  input?: Record<string, unknown>;
  // info 工具调用 ID
  toolCallId?: string;
  // info 消息列表
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  messages?: any[];
}

// info 判断工具是否需要审批
// info 返回 true 表示需要用户审批（SDK 暂停在 execute 之前）
// info fail-closed：策略快照不可用时返回 true（默认需审批）
export async function isApprovalGated(
  toolName: string,
  policySnapshot: ToolPolicySnapshot | null,
  opts?: ApprovalGateOptions,
): Promise<boolean> {
  // info 无策略快照 → fail-closed，默认需审批
  if (!policySnapshot) {
    return true;
  }

  const access = policySnapshot.resolve(toolName, opts?.input);
  return access.approval === 'prompt';
}
