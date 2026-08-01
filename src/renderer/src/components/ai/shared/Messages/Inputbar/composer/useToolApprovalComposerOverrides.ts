// info 工具审批 Composer 覆盖层 Hook
// info 根据消息 parts 创建 AskUserQuestion / PermissionRequest 的 ComposerOverride

import { useCallback, useMemo, useState } from 'react';

import type { ComposerOverride } from './ComposerContext';
import { createAskUserQuestionComposerOverride } from './variants/AskUserQuestionComposer';
import type { MessageToolApprovalMatch } from './variants/askUserQuestionComposerRequest';
import { findLatestPendingAskUserQuestionRequest } from './variants/askUserQuestionComposerRequest';
import { createPermissionRequestComposerOverride } from './variants/PermissionRequestComposer';
import { findLatestPendingPermissionRequest } from './variants/permissionRequestComposerRequest';

// info 本地消息 Part 类型
interface YuanMessagePart {
  type: string;
  [key: string]: unknown;
}

// info 消息流式层类型
export interface MessageStreamingLayers {
  liveMessageIds: readonly string[];
  historyPartsByMessageId: Record<string, YuanMessagePart[]>;
}

// info 统一工具审批输入类型（桥接 AskUserQuestion 和 PermissionRequest 变体）
export interface MessageToolApprovalInput {
  match: MessageToolApprovalMatch;
  approved: boolean;
  updatedInput?: Record<string, unknown>;
  reason?: string;
}

// info Hook 选项类型
export interface ToolApprovalComposerOverridesOptions {
  partsByMessageId: Record<string, YuanMessagePart[]>;
  streamingLayers?: MessageStreamingLayers;
  onRespond: (input: MessageToolApprovalInput) => void | Promise<void>;
}

// info 创建工具审批 Composer 覆盖层
export function useToolApprovalComposerOverrides({
  partsByMessageId,
  streamingLayers,
  onRespond,
}: ToolApprovalComposerOverridesOptions): readonly ComposerOverride[] {
  const [dismissedApprovalIds, setDismissedApprovalIds] = useState<ReadonlySet<string>>(() => new Set());

  const settledHistoryParts = useMemo<Record<string, YuanMessagePart[]> | null>(() => {
    if (!streamingLayers) return null;

    const liveMessageIdSet = new Set(streamingLayers.liveMessageIds);
    const historyParts: Record<string, YuanMessagePart[]> = {};
    for (const [messageId, parts] of Object.entries(streamingLayers.historyPartsByMessageId)) {
      if (!liveMessageIdSet.has(messageId)) historyParts[messageId] = parts || [];
    }
    return historyParts;
  }, [streamingLayers]);

  const currentParts = useMemo<Record<string, YuanMessagePart[]>>(() => {
    if (!streamingLayers) return partsByMessageId;

    const liveParts: Record<string, YuanMessagePart[]> = {};
    for (const messageId of streamingLayers.liveMessageIds) {
      const parts = partsByMessageId[messageId];
      if (parts) liveParts[messageId] = parts;
    }
    return liveParts;
  }, [streamingLayers, partsByMessageId]);

  // info 桥接函数：将 YuanMessagePart 转换为 UIMessagePart 给 findLatest 函数使用
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const bridge = (parts: Record<string, YuanMessagePart[]>) => parts as Record<string, any>;

  const historyAskUserQuestionRequest = useMemo(
    () => (settledHistoryParts ? findLatestPendingAskUserQuestionRequest(bridge(settledHistoryParts)) : null),
    [settledHistoryParts],
  );

  const currentAskUserQuestionRequest = useMemo(
    () => findLatestPendingAskUserQuestionRequest(bridge(currentParts)),
    [currentParts],
  );

  const askUserQuestionRequest = currentAskUserQuestionRequest ?? historyAskUserQuestionRequest;

  const historyPermissionRequest = useMemo(
    () => (settledHistoryParts ? findLatestPendingPermissionRequest(bridge(settledHistoryParts)) : null),
    [settledHistoryParts],
  );

  const currentPermissionRequest = useMemo(
    () => findLatestPendingPermissionRequest(bridge(currentParts)),
    [currentParts],
  );

  const permissionRequest = currentPermissionRequest ?? historyPermissionRequest;

  const visiblePermissionRequest =
    permissionRequest && !dismissedApprovalIds.has(permissionRequest.approvalId) ? permissionRequest : null;

  const optimisticallyRespond = useCallback(
    async (input: MessageToolApprovalInput) => {
      const approvalId = input.match.approvalId;
      setDismissedApprovalIds((current) => new Set(current).add(approvalId));

      try {
        await onRespond(input);
      } catch {
        setDismissedApprovalIds((current) => {
          const next = new Set(current);
          next.delete(approvalId);
          return next;
        });
        throw new Error('工具审批响应失败');
      }
    },
    [onRespond],
  );

  // info 类型桥接：统一 MessageToolApprovalInput → 变体特定回调类型
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const respondFn = onRespond as any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const optimisticFn = optimisticallyRespond as any;

  return useMemo(() => {
    const overrides: ComposerOverride[] = [];

    if (askUserQuestionRequest) {
      overrides.push(
        createAskUserQuestionComposerOverride({
          request: askUserQuestionRequest,
          onRespond: respondFn,
        }),
      );
    }

    if (visiblePermissionRequest) {
      overrides.push(
        createPermissionRequestComposerOverride({
          request: visiblePermissionRequest,
          onRespond: optimisticFn,
        }),
      );
    }

    return overrides;
  }, [askUserQuestionRequest, respondFn, optimisticFn, visiblePermissionRequest]);
}
