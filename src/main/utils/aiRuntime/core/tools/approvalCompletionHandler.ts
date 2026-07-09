// info 审批完成处理器 — stream end 后检测待审批工具并广播
// info 所有 Feature Agent 共用此处理逻辑，避免代码重复
// info 检测逻辑：finishReason === 'tool-calls' 且 toolCall 无对应 toolResult → 待审批

import type { AiRuntimeStreamResult } from '../types';
import type { ModelMessage } from 'ai';
import { getStreamManager } from '../stream';
import { getApprovalRegistry } from './index';
import { aiLogger } from '../../../logger';
import type { PendingApproval } from '../../../ai/tools/_shared/approvalTypes';

// info 生成唯一审批 ID
function generateApprovalId(): string {
  return `approval_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
}

// info 流完成处理结果
export interface StreamCompletionResult {
  // info 是否有待审批项
  hasPendingApprovals: boolean;
  // info 最终消息（用于 continue-conversation）
  finalMessage?: ModelMessage;
}

// info 处理流完成 — 检测待审批工具并广播
// info 返回 hasPendingApprovals=true 时，调用方不应 broadcastDone
// info 返回 hasPendingApprovals=false 时，调用方按正常流程 broadcastDone
export function handleStreamCompletion(
  topicId: string,
  executionId: string,
  result: AiRuntimeStreamResult,
  finalMessage?: ModelMessage,
): StreamCompletionResult {
  // info 检测：finishReason 为 tool-calls 且有无结果工具调用的工具 → 待审批
  const pendingToolCalls = result.toolCalls.filter((tc) => tc.result === undefined);

  if (pendingToolCalls.length === 0) {
    return { hasPendingApprovals: false };
  }

  aiLogger.info(
    `[approvalCompletionHandler] 检测到 ${pendingToolCalls.length} 个待审批工具调用`,
  );

  const streamManager = getStreamManager();
  const registry = getApprovalRegistry();

  for (const tc of pendingToolCalls) {
    const approvalId = generateApprovalId();

    // info 注册到审批注册表（等待用户决策）
    const pendingEntry: Omit<PendingApproval, 'createdAt'> = {
      approvalId,
      toolCallId: approvalId, // info 使用 approvalId 作为 toolCallId
      toolName: tc.toolName,
      originalInput: tc.args,
      resolve: () => {
        // info resolve 由 ToolApprovalRegistry.dispatch 层设置
        // info 此处为空占位，实际在 register() 内部替换
      },
    };

    // info 包装 Promise 供 dispatch 使用
    registry.register({
      ...pendingEntry,
      resolve: (permissionResult) => {
        aiLogger.info(
          `[approvalCompletionHandler] 审批结果: tool=${tc.toolName}, approved=${permissionResult.approved}`,
        );
      },
    });

    // info 广播审批请求到所有监听器
    streamManager.broadcastApprovalRequest(
      topicId,
      executionId,
      approvalId,
      approvalId,
      tc.toolName,
      { args: tc.args },
    );

    aiLogger.info(
      `[approvalCompletionHandler] 已广播审批请求: approvalId=${approvalId}, tool=${tc.toolName}`,
    );
  }

  return { hasPendingApprovals: true, finalMessage };
}
