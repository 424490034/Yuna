// info 审批完成处理器 — stream end 后检测待审批工具并广播
// info 所有 Feature Agent 共用此处理逻辑，避免代码重复
// info 检测逻辑：finishReason === 'tool-calls' 且 toolCall 无对应 toolResult → 待审批

import type { AiRuntimeStreamResult } from '../types';
import type { ModelMessage } from 'ai';
import { getStreamManager } from '../stream';
import { getApprovalRegistry } from './index';
import { aiLogger } from '../../../logger';
import { getContinueConversationHandler } from '../../../../ipcRenderer/aiToolApproval';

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
// info alreadyApprovedToolCallIds: 已在流中被 SDK needsApproval 广播过审批请求的工具调用 ID 集合，
// info 这些工具已通过 tool-approval-request 事件通知前端，避免流结束后重复注册与广播（双重审批）
// info a7: 优先按 toolCallId 粒度去重（同一工具多次调用不互相误伤）；
// info 若工具调用缺失 toolCallId 则回退到 toolName 匹配（兼容无 toolCallId 场景）
// info B-P1-1: failedToolCallIds — 工具执行失败（tool-error）的调用 ID 集合，
// info 失败工具不应弹审批卡片（模型会在后续 step 中收到错误并自行修正）
export function handleStreamCompletion(
  topicId: string,
  executionId: string,
  result: AiRuntimeStreamResult,
  finalMessage?: ModelMessage,
  alreadyApprovedToolCallIds?: ReadonlySet<string>,
  failedToolCallIds?: ReadonlySet<string>,
): StreamCompletionResult {
  // info 门控：仅 finishReason === 'tool-calls' 才可能产生待审批
  // info 工具全部执行成功（模型继续生成）或执行失败（finishReason=stop/error）均不属于待审批
  if (result.finishReason !== 'tool-calls') {
    return { hasPendingApprovals: false };
  }

  // info 检测：finishReason 为 tool-calls 且有无结果工具调用的工具 → 待审批
  // info 排除已在流中广播过审批请求的工具调用，防止同一工具调用出现两条审批卡片
  // info B-P1-1: 排除执行失败（tool-error）的工具调用，失败工具由模型自行修正而非等待审批
  const pendingToolCalls = result.toolCalls.filter((tc) => {
    if (tc.result !== undefined) return false;
    // info 优先按 toolCallId 精确匹配（同工具多次调用互不误伤）
    if (tc.toolCallId && alreadyApprovedToolCallIds?.has(tc.toolCallId)) {
      return false;
    }
    // info toolCallId 缺失时回退 toolName 匹配（兼容旧事件无 toolCallId 场景）
    if (!tc.toolCallId && alreadyApprovedToolCallIds?.has(tc.toolName)) {
      return false;
    }
    // info 排除执行失败的工具调用（tool-error）
    if (tc.toolCallId && failedToolCallIds?.has(tc.toolCallId)) {
      return false;
    }
    if (!tc.toolCallId && failedToolCallIds?.has(tc.toolName)) {
      return false;
    }
    return true;
  });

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
    // info resolve 回调触发 continue-conversation 恢复对话（复用 IPC 注入的 handler）
    // info 确保审批通过/拒绝后对话能继续，避免 resolve 空占位导致对话冻结
    registry.register({
      approvalId,
      toolCallId: approvalId, // info 使用 approvalId 作为 toolCallId
      // info M7: 记录归属会话，供 ToolApprovalRegistry.abort 按 topicId 批量中止
      topicId,
      toolName: tc.toolName,
      originalInput: tc.args,
      resolve: (permissionResult) => {
        aiLogger.info(
          `[approvalCompletionHandler] 审批结果: tool=${tc.toolName}, approved=${permissionResult.approved}`,
        );
        const handler = getContinueConversationHandler();
        if (!handler || !topicId) {
          aiLogger.warn(
            `[approvalCompletionHandler] continueConversationHandler 未就绪或缺少 topicId，无法恢复对话`,
          );
          return;
        }
        void handler({
          approvalId,
          approved: permissionResult.approved,
          reason: permissionResult.reason,
          updatedInput: permissionResult.updatedInput,
          topicId,
          anchorId: executionId,
          // info a6: 透传工具名与入参，供 continue-conversation 审批通过后主动执行工具
          // info 修复"恢复对话不执行工具/tool-result 未回传 → MCP 工具二次弹审批"
          toolName: tc.toolName,
          toolArgs: tc.args,
        }).catch((error: unknown) => {
          aiLogger.error(
            `[approvalCompletionHandler] 恢复对话失败: ${error instanceof Error ? error.message : String(error)}`,
          );
        });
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
