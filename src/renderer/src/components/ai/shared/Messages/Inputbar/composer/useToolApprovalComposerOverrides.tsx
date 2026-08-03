// info 工具审批 Composer 覆盖层 Hook
// info 消费 useAiChat 的 pendingApprovals，生成 ComposerOverride[]
// info 覆盖层在 ComposerCore 中替换主 Inputbar，审批完成自动恢复

import { useMemo } from 'react';

import { PermissionRequestComposer } from './components/PermissionRequestComposer';
import { AskUserQuestionComposer } from './components/AskUserQuestionComposer';
import type { ComposerOverride } from './ComposerContext';
import type { PendingApproval } from '../../../hooks/useAiChat';

// info Hook 选项类型
export interface ToolApprovalComposerOverridesOptions {
  // info 待审批列表
  pendingApprovals: PendingApproval[];
  // info 同意审批
  approveApproval: (approvalId: string, updatedInput?: Record<string, unknown>) => void;
  // info 拒绝审批
  denyApproval: (approvalId: string) => void;
}

// info 创建工具审批 Composer 覆盖层
export function useToolApprovalComposerOverrides({
  pendingApprovals,
  approveApproval,
  denyApproval,
}: ToolApprovalComposerOverridesOptions): readonly ComposerOverride[] {
  return useMemo(() => {
    if (!pendingApprovals.length) return [];

    const overrides: ComposerOverride[] = pendingApprovals.map((approval) => {
      const isAskUserQuestion = approval.toolName === 'askUserQuestion';

      if (isAskUserQuestion) {
        return {
          id: `tool-approval:${approval.approvalId}`,
          priority: 100,
          render: () => (
            <AskUserQuestionComposer
              pendingQuestion={{
                question: String(approval.toolArgs?.question ?? ''),
                answers: (approval.toolArgs?.answers as string[]) ?? [],
              }}
              onAnswer={(answer) => approveApproval(approval.approvalId, { answer })}
            />
          ),
        };
      }

      return {
        id: `tool-approval:${approval.approvalId}`,
        priority: 90,
        render: () => (
          <PermissionRequestComposer
            pendingApproval={{
              toolName: approval.toolName,
              toolCallId: approval.toolCallId,
              serverName: 'unknown',
            }}
            onRespond={(_toolCallId, action) => {
              if (action === 'approve') {
                approveApproval(approval.approvalId);
              } else {
                denyApproval(approval.approvalId);
              }
            }}
          />
        ),
      };
    });

    return overrides;
  }, [pendingApprovals, approveApproval, denyApproval]);
}