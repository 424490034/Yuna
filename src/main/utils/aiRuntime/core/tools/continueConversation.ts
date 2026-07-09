// info continue-conversation 实现 — 审批通过后恢复对话流
// info 重新调用 streamChat()，消费 fullStream 并广播 chunks
// info AI SDK 识别 approval-responded 状态后执行工具的 execute()
// info 支持多轮工具审批循环：模型可能多次调用需审批的工具

import type { ApprovalDecision } from '../../../ai/tools/_shared/approvalTypes';
import type { ToolSet, ModelMessage } from 'ai';
import { getAiRuntimeCore } from '../AiRuntimeCore';
import { getStreamManager } from '../stream';
import { consumeStream } from './streamConsumer';
import { aiLogger } from '../../../logger';

// info continue-conversation 参数
export interface ContinueConversationParams {
  // info 会话 ID
  topicId: string;
  // info 锚点执行 ID
  executionId: string;
  // info 审批决策列表
  decisions: ApprovalDecision[];
  // info 工具集
  tools: ToolSet;
  // info 原始工具（用于重新创建适配器）
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  rawTools?: any[];
  // info 系统提示词
  systemPrompt?: string;
  // info 上次响应的文本
  previousText?: string;
  // info 中止信号
  abortSignal?: AbortSignal;
}

// info 根据审批决策构造继续对话的消息
// info 对于 askUserQuestion，将用户答案格式化到消息中，防止模型反复提问
// info 根据单个审批决策构造继续对话的消息
// info 供 Terminal/Edge chat handler 和 continueConversation 共用
export function buildContinueMessageFromDecision(
  toolName: string,
  toolArgs: Record<string, unknown>,
  updatedInput: Record<string, unknown> | undefined,
): string {
  // info askUserQuestion：提取问题和答案，构造结构化消息
  if (toolName === 'askUserQuestion') {
    const questions = toolArgs.questions as Array<{
      header: string;
      question: string;
      options: Array<{ label: string }>;
    }> | undefined;
    const answers = updatedInput?.answers as Record<string, string> | undefined;

    if (questions && answers && Object.keys(answers).length > 0) {
      const answerParts: string[] = ['用户已回答以下问题：'];
      for (let i = 0; i < questions.length; i++) {
        const q = questions[i];
        const questionKey = `question_${i}`;
        const rawAnswer = answers[questionKey];
        if (rawAnswer !== undefined) {
          const selectedLabels = rawAnswer
            .split(',')
            .map((idx) => {
              const optionIndex = parseInt(idx, 10);
              return q.options[optionIndex]?.label ?? idx;
            })
            .join('、');
          answerParts.push(`- ${q.header}: ${selectedLabels}`);
        } else {
          answerParts.push(`- ${q.header}: 未回答`);
        }
      }
      answerParts.push('');
      answerParts.push('请根据用户的选择继续推进任务。');
      return answerParts.join('\n');
    }
    return '用户已确认，请基于上下文继续推进';
  }

  // info confirmOperation 等确认类工具
  if (toolName === 'confirmOperation') {
    return '用户已确认该操作，请继续执行。';
  }

  return '用户已响应，请基于上下文继续推进';
}

function buildContinueMessage(decisions: ApprovalDecision[]): string {
  // info 遍历所有决策，提取 askUserQuestion 的用户答案
  for (const decision of decisions) {
    if (!decision.approved || !decision.updatedInput) continue;

    const answers = decision.updatedInput.answers as Record<string, string> | undefined;
    const questions = decision.updatedInput.questions as Array<{
      header: string;
      question: string;
      options: Array<{ label: string }>;
    }> | undefined;

    if (questions && answers && Object.keys(answers).length > 0) {
      const answerParts: string[] = ['用户已回答以下问题：'];
      for (let i = 0; i < questions.length; i++) {
        const q = questions[i];
        const questionKey = `question_${i}`;
        const rawAnswer = answers[questionKey];
        if (rawAnswer !== undefined) {
          // info 多选答案以逗号分隔的索引，转换为选项文本
          const selectedLabels = rawAnswer
            .split(',')
            .map((idx) => {
              const optionIndex = parseInt(idx, 10);
              return q.options[optionIndex]?.label ?? idx;
            })
            .join('、');
          answerParts.push(`- ${q.header}: ${selectedLabels}`);
        } else {
          answerParts.push(`- ${q.header}: 未回答`);
        }
      }
      answerParts.push('');
      answerParts.push('请根据用户的选择继续推进任务。');
      return answerParts.join('\n');
    }
  }

  // info 确认类工具（confirmOperation 等）
  for (const decision of decisions) {
    if (decision.approved) {
      return '用户已确认该操作，请继续执行。';
    }
  }

  // info 通用回退消息
  return '用户已响应，请基于上下文继续推进';
}

// info 继续对话 — 审批通过后恢复 AI 流
// info 支持多轮审批循环：模型可能多次调用需审批的工具，每轮审批后继续
export async function continueConversation(
  params: ContinueConversationParams,
): Promise<void> {
  const {
    topicId,
    executionId,
    decisions,
    tools,
    rawTools,
    systemPrompt,
    previousText,
    abortSignal,
  } = params;

  aiLogger.info(
    `[continueConversation] 恢复对话: topicId=${topicId}, executionId=${executionId}, decisions=${decisions.length}`,
  );

  const streamManager = getStreamManager();
  const aiRuntimeCore = getAiRuntimeCore();

  // info 使用调度锁防止同一 topicId 并发续接 — 避免孤儿 PENDING 行和消息乱序
  return streamManager.withDispatchLock(topicId, async () => {
    // info 构造本轮继续消息（含用户答案）
    const continueMessage = buildContinueMessage(decisions);

    // info 当前累积的助手回复文本（多轮叠加）
    let accumulatedText = previousText ?? '';

    // info 创建内部 AbortController — 可通过外部 signal 或 StreamManager.abort() 联动中止
    const internalController = new AbortController();

    // info 外部信号联动：外部 abort 时同步中止内部 controller
    if (abortSignal) {
      if (abortSignal.aborted) {
        internalController.abort(abortSignal.reason);
      } else {
        abortSignal.addEventListener('abort', () => {
          internalController.abort(abortSignal.reason);
        }, { once: true });
      }
    }

    // info 多轮审批循环：模型可能多次调用需审批的工具
    // info 每轮审批通过后继续，直到无待审批项或对话自然结束
    const currentSystemPrompt = systemPrompt;
    const currentAbortSignal = internalController.signal;
    let round = 0;
    let shouldContinue = true;

    try {
    while (shouldContinue) {
      if (currentAbortSignal.aborted) {
        aiLogger.info('[continueConversation] 已中止，退出循环');
        shouldContinue = false;
        break;
      }

      round++;
      // info 每轮使用新的 executionId，让渲染进程创建新 UI 消息
      // info 避免新旧流的 toolCallId 冲突（AI SDK 要求 toolCallId 在同一消息内唯一）
      const currentExecutionId = `${executionId}-continue-${round}`;

      aiLogger.info(
        `[continueConversation] 第 ${round} 轮对话: topicId=${topicId}, executionId=${currentExecutionId}`,
      );

      // info 创建新的执行单元（而非 resume 旧执行，避免 toolCallId 冲突）
      streamManager.createExecution(topicId, currentExecutionId);
      streamManager.updateStatus(topicId, 'streaming');

      try {
        // info 构建消息历史（包含已累积的助手回复文本）
        const messages: ModelMessage[] = [];
        if (accumulatedText) {
          messages.push({
            role: 'assistant',
            content: accumulatedText,
          });
        }

        // info 重新调用 streamChat()，继续对话
        // info 注入 conversationId 到 requestContext，供 needsApproval 的会话级缓存读取
        const { streamResult } = await aiRuntimeCore.streamChat({
          systemPrompt: currentSystemPrompt ?? '',
          userMessage: continueMessage,
          tools,
          rawTools,
          abortSignal: currentAbortSignal,
          contextMessages: messages.length > 0 ? messages : undefined,
          requestContext: { conversationId: topicId },
        });

        // info 消费新流并广播到 StreamManager（使用新 executionId）
        const result = await consumeStream({
          topicId,
          executionId: currentExecutionId,
          signal: currentAbortSignal,
          streamResult,
          broadcastDoneOnComplete: false, // info 由本函数控制广播时机
        });

        // info 累积助手回复文本
        if (result.text) {
          accumulatedText = accumulatedText
            ? `${accumulatedText}\n${result.text}`
            : result.text;
        }

        if (result.hasPendingApprovals) {
          // info 恢复后仍有待审批项 → 等待用户进一步操作后再次进入本函数
          aiLogger.info(
            `[continueConversation] 第 ${round} 轮后仍有待审批项，等待用户进一步操作`,
          );
          // info 不广播 done，流保持 awaiting-approval 状态
          return;
        }

        // info 无待审批项：正常广播 done（使用当前 executionId）
        const finalMessage: ModelMessage = {
          role: 'assistant',
          content: accumulatedText,
        };
        streamManager.broadcastDone(topicId, {
          topicId,
          executionId: currentExecutionId,
          finalMessage,
        });

        aiLogger.info(
          `[continueConversation] 对话恢复完成: topicId=${topicId}, rounds=${round}`,
        );
        return;
      } catch (error) {
        aiLogger.error(
          `[continueConversation] 第 ${round} 轮对话恢复失败: ${error instanceof Error ? error.message : String(error)}`,
        );
        streamManager.broadcastError(topicId, {
          topicId,
          executionId: currentExecutionId,
          error: error instanceof Error ? error : new Error(String(error)),
        });
        return;
      }
    }
    } finally {
      // info 确保内部 AbortController 在退出时已中止，释放资源
      if (!internalController.signal.aborted) {
        internalController.abort('continue-conversation-completed');
      }
    }
  });
}
