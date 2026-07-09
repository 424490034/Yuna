// info 审批决策应用 — 将用户审批决策应用到消息 parts
// info 翻转 ToolCallPart 的 approvalState：approval-requested → approval-responded
// info 解决 continue-conversation 消息上下文构建问题

import type { ApprovalDecision } from '../../../ai/tools/_shared/approvalTypes';

// info 工具调用 Part（扩展审批字段，与 renderer parts.ts 对齐）
export interface ToolCallPartWithApproval {
  type: 'tool-call';
  toolCallId: string;
  toolName: string;
  args: Record<string, unknown>;
  // info F36 新增审批字段
  approvalState?: 'approval-requested' | 'approval-responded';
  approvalId?: string;
  approval?: {
    approved: boolean;
    reason?: string;
  };
}

// info 消息 Part 联合类型（简化版，仅含审批相关字段）
export type MessagePart = ToolCallPartWithApproval | { type: string; [key: string]: unknown };

// info 构建审批决策查找 Map（approvalId → ApprovalDecision）
function buildDecisionMap(
  decisions: readonly ApprovalDecision[],
): Map<string, ApprovalDecision> {
  const map = new Map<string, ApprovalDecision>();
  for (const d of decisions) {
    map.set(d.approvalId, d);
  }
  return map;
}

// info 将审批决策应用到消息 parts
// info 遍历 parts，对匹配的 ToolCallPart 翻转 approvalState
// info approval-requested → approval-responded（批准）
// info approval-requested → 移除（拒绝，不执行工具）
export function applyApprovalDecisions(
  parts: readonly MessagePart[],
  decisions: readonly ApprovalDecision[],
): MessagePart[] {
  const decisionMap = buildDecisionMap(decisions);

  return parts.map((part) => {
    if (part.type !== 'tool-call') {
      return part;
    }

    const toolPart = part as ToolCallPartWithApproval;

    // info 无审批状态 → 不处理
    if (!toolPart.approvalState || toolPart.approvalState !== 'approval-requested') {
      return part;
    }

    // info 无 approvalId → 无法匹配决策，保持原状
    if (!toolPart.approvalId) {
      return part;
    }

    const decision = decisionMap.get(toolPart.approvalId);
    if (!decision) {
      return part;
    }

    // info 拒绝 → 移除该 part（工具不执行）
    if (!decision.approved) {
      return null;
    }

    // info 批准 → 翻转状态为 approval-responded
    return {
      ...toolPart,
      approvalState: 'approval-responded' as const,
      approval: {
        approved: true,
        reason: decision.reason,
      },
    };
  }).filter((part): part is MessagePart => part !== null);
}
