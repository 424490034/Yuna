// info 统一审批状态 Hook — 封装审批状态判断和操作方法
// info 读取 ToolApprovalContext + useToolApprovalBridge，提供简化 API

import { useState, useCallback } from 'react';
import { useToolApproval } from '../context/ToolApprovalContext';
import { useToolApprovalBridge } from './useToolApprovalBridge';
import type { ToolApprovalRequest, ToolApprovalState } from '../types/approval';

// info 审批操作方法
export interface ToolApprovalActions {
  // info 批准
  confirm: (updatedInput?: Record<string, unknown>) => Promise<void>;
  // info 拒绝
  cancel: (reason?: string) => Promise<void>;
}

// info useToolApproval 返回值
export interface UseToolApprovalResult extends ToolApprovalState {
  // info 审批操作方法
  actions: ToolApprovalActions;
  // info 当前审批请求
  request: ToolApprovalRequest | null;
}

// info 统一审批状态 Hook
// info 封装审批状态判断和操作方法，组件无需关心 Context 和 IPC 细节
export function useToolApprovalState(
  toolCallId?: string,
  topicId?: string,
): UseToolApprovalResult {
  const approvalCtx = useToolApproval();
  const respondToApproval = useToolApprovalBridge();
  const [isSubmitting, setIsSubmitting] = useState(false);

  // info 查找当前工具的审批请求
  const request =
    toolCallId && approvalCtx
      ? approvalCtx.pendingApprovals.find((r) => r.toolCallId === toolCallId) ?? null
      : null;

  const isWaiting = request !== null;
  const isExecuting = false;

  // info 批准操作
  const confirm = useCallback(
    async (updatedInput?: Record<string, unknown>) => {
      if (!request) return;
      setIsSubmitting(true);
      try {
        await respondToApproval({
          approvalId: request.approvalId,
          approved: true,
          updatedInput,
          topicId,
        });
        approvalCtx?.removePendingApproval(request.approvalId);
      } finally {
        setIsSubmitting(false);
      }
    },
    [request, respondToApproval, approvalCtx, topicId],
  );

  // info 拒绝操作
  const cancel = useCallback(
    async (reason?: string) => {
      if (!request) return;
      setIsSubmitting(true);
      try {
        await respondToApproval({
          approvalId: request.approvalId,
          approved: false,
          reason,
          topicId,
        });
        approvalCtx?.removePendingApproval(request.approvalId);
      } finally {
        setIsSubmitting(false);
      }
    },
    [request, respondToApproval, approvalCtx, topicId],
  );

  return {
    isWaiting,
    isExecuting,
    isSubmitting,
    input: request?.toolArgs,
    request,
    actions: { confirm, cancel },
  };
}
