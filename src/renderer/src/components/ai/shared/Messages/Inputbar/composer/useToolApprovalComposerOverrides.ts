// info 工具审批 Composer 覆盖层 Hook
// info 消费 useAiChat 的 pendingApprovals，生成 ComposerOverride[]
// info 覆盖层在 ComposerCore 中替换主 Inputbar，审批完成自动恢复

import { useMemo } from 'react';
import type { ReactNode } from 'react';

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
  // info 始终同意（将该工具加入白名单）
  alwaysAllowApproval?: (approvalId: string) => void;
  // info askUserQuestion 的覆盖层渲染内容（由调用方注入，避免循环依赖）
  renderAskUserQuestion?: (approval: PendingApproval) => ReactNode;
  // info 通用工具审批的覆盖层渲染内容（由调用方注入）
  renderToolApproval?: (approval: PendingApproval) => ReactNode;
}

// info 创建工具审批 Composer 覆盖层
export function useToolApprovalComposerOverrides({
  pendingApprovals,
  renderAskUserQuestion,
  renderToolApproval,
}: ToolApprovalComposerOverridesOptions): readonly ComposerOverride[] {
  return useMemo(() => {
    if (!pendingApprovals.length) return [];

    const overrides: ComposerOverride[] = pendingApprovals.map((approval) => {
      const isAskUserQuestion = approval.toolName === 'askUserQuestion';
      const render = isAskUserQuestion ? renderAskUserQuestion : renderToolApproval;

      return {
        id: `tool-approval:${approval.approvalId}`,
        priority: 1,
        render: () => render?.(approval) ?? null,
      };
    });

    return overrides;
  }, [pendingApprovals, renderAskUserQuestion, renderToolApproval]);
}
