// info 共享流消费器 — consumeStream 供 Agent 和 continueConversation 共用
// info 消费 streamResult.fullStream，广播 chunks 到 StreamManager
// info 流结束后检测待审批工具，有审批则广播审批请求，无则广播 done
// info P0-D: 使用 FinalMessageAccumulator 维护结构化消息快照（text + reasoning + toolCalls + error）

import type { StreamTextResult, ToolSet, ModelMessage } from 'ai';
import { adaptChatStream } from '../chatStreamAdapter';
import { getStreamManager } from '../stream';
import { collectStreamResult } from '../streamCollector';
import { handleStreamCompletion } from './approvalCompletionHandler';
import { aiLogger } from '../../../logger';
import type { ChatChunk } from '../stream/types';
import { FinalMessageAccumulator } from '../stream/finalMessageAccumulator';

// info 流消费选项
export interface ConsumeStreamOptions {
  // info 会话 ID
  topicId: string;
  // info 执行单元 ID
  executionId: string;
  // info 中止信号
  signal?: AbortSignal;
  // info 流结果
  streamResult: StreamTextResult<ToolSet, never>;
  // info 是否需要在流结束后广播 done（默认 true）
  // info continue-conversation 场景设为 false，由外部控制
  broadcastDoneOnComplete?: boolean;
}

// info 流消费结果
export interface ConsumeStreamResult {
  // info 累积的完整回复文本
  text: string;
  // info 收集的最终结果（含 finishReason、toolCalls）
  collectResult: Awaited<ReturnType<typeof collectStreamResult>>;
  // info 是否有待审批项（需继续等待用户审批）
  hasPendingApprovals: boolean;
}

// info 消费 AI 流 — 完整流程（chunk 广播 + 完成检测 + 审批处理）
export async function consumeStream(
  options: ConsumeStreamOptions,
): Promise<ConsumeStreamResult> {
  const {
    topicId,
    executionId,
    signal,
    streamResult,
    broadcastDoneOnComplete = true,
  } = options;

  const streamManager = getStreamManager();

  // info 将当前流循环 Promise 注册到 StreamManager，使 onStop() 能等待实际流完成
  let resolveLoop: () => void = () => {};
  const loopPromise = new Promise<void>((resolve) => { resolveLoop = resolve; });
  streamManager.setLoopPromise(topicId, executionId, loopPromise);

  const textAcc = { text: '' };
  // info P0-D: 结构化累加器 — 维护 text + reasoning + toolCalls + error
  const accumulator = new FinalMessageAccumulator();
  // info 记录流中已由 SDK needsApproval 广播过审批请求的工具调用 ID
  // info 流结束 handleStreamCompletion 据此排除，避免同一工具调用双重审批（双卡片 + 重复恢复对话）
  // info a7: 按 toolCallId 粒度记录，避免同一工具多次调用被 toolName 去重误伤
  const alreadyApprovedToolCallIds = new Set<string>();
  // info 记录执行失败（tool-error）的工具调用 ID — 流结束据此排除，避免失败工具被误判为待审批
  const failedToolCallIds = new Set<string>();

  try {
    // info 消费流式输出，广播每个 chunk 到 StreamManager
    for await (const event of adaptChatStream(streamResult, { signal }, textAcc, accumulator)) {
      if (event.type === 'tool-approval-request') {
        if (event.toolCallId) {
          alreadyApprovedToolCallIds.add(event.toolCallId);
        } else {
          // info 事件缺失 toolCallId 时回退按 toolName 记录（兼容旧事件）
          alreadyApprovedToolCallIds.add(event.toolName);
        }
      }
      if (event.type === 'tool-error') {
        if (event.toolCallId) {
          failedToolCallIds.add(event.toolCallId);
        } else {
          failedToolCallIds.add(event.toolName);
        }
      }
      streamManager.broadcastChunk(topicId, executionId, {
        topicId,
        executionId,
        chunk: event as ChatChunk,
      });
    }

    // info 收集最终结果
    const collectResult = await collectStreamResult(streamResult);

    // info P0-D: 把 finishReason 同步到累加器
    accumulator.setFinishReason(collectResult.finishReason);

    // info 检测待审批工具（排除已广播审批请求/已失败的工具调用，防止双重审批或误判）
    const completionResult = handleStreamCompletion(
      topicId,
      executionId,
      collectResult,
      undefined,
      alreadyApprovedToolCallIds,
      failedToolCallIds,
    );

    if (completionResult.hasPendingApprovals) {
      // info 有待审批项：不广播 done，流保持 awaiting-approval 状态
      aiLogger.info(
        `[streamConsumer] topicId=${topicId} 等待用户审批，不广播 done`,
      );
      return {
        text: textAcc.text,
        collectResult,
        hasPendingApprovals: true,
      };
    }

    // info 无待审批项：正常广播 done
    if (broadcastDoneOnComplete) {
      // info P0-D: 使用累加器构建结构化 finalMessage（含错误 fold）
      const finalMessage: ModelMessage = accumulator.toModelMessage();
      streamManager.broadcastDone(topicId, {
        topicId,
        executionId,
        finalMessage,
      });
    }

    return {
      text: textAcc.text,
      collectResult,
      hasPendingApprovals: false,
    };
  } finally {
    resolveLoop();
  }
}
