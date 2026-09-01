// info continue-conversation 实现 — 审批通过后恢复对话流
// info 重新调用 streamChat()，消费 fullStream 并广播 chunks
// info AI SDK 识别 approval-responded 状态后执行工具的 execute()
// info 支持多轮工具审批循环：模型可能多次调用需审批的工具

import type { ApprovalDecision } from '../../../ai/tools/_shared/approvalTypes';
import type { ToolSet, ModelMessage } from 'ai';
import { getAiRuntimeCore } from '../AiRuntimeCore';
import { getStreamManager } from '../stream';
import { consumeStream } from './streamConsumer';
import { getToolRegistry } from './index';
import { markToolApproved } from '../toolAdapter';
import { runWithRequestContext } from '../requestContext';
import { aiLogger } from '../../../logger';

// info 工具主动执行的超时（与 toolAdapter 中 TOOL_EXECUTION_TIMEOUT_MS 对齐）
const DIRECT_TOOL_EXECUTION_TIMEOUT_MS = 60_000;

// info 纯确认类工具白名单（与 toolExecutor 保持一致）：审批通过后仅返回文本提示，无需真实执行
const CONFIRM_ONLY_TOOLS = new Set(['askUserQuestion', 'confirmOperation']);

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
  // info 审批恢复前的原始会话历史（原始 user/assistant 消息序列）
  // info 缺失时恢复对话只剩继续消息，模型看不到用户最初的问题与中间轮次
  contextMessages?: ModelMessage[];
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
    const questions = toolArgs.questions as
      | Array<{
          header: string;
          question: string;
          options: Array<{ label: string }>;
        }>
      | undefined;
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

// info 执行单个工具并把结果格式化为继续消息（超时保护 60s）
async function runToolAndBuildMessage(
  toolName: string,
  input: Record<string, unknown>,
  execute: (input: Record<string, unknown>) => Promise<unknown>,
): Promise<string> {
  try {
    const execPromise = execute(input);
    const timeoutPromise = new Promise<never>((_, reject) => {
      const timer = setTimeout(
        () => reject(new Error(`工具 "${toolName}" 执行超时`)),
        DIRECT_TOOL_EXECUTION_TIMEOUT_MS,
      );
      timer.unref?.();
    });
    const result = await Promise.race([execPromise, timeoutPromise]);
    const resultText =
      typeof result === 'string' ? result : JSON.stringify(result, null, 2);
    return [
      `工具 ${toolName} 已执行完成。`,
      '',
      '调用参数：',
      Object.keys(input).length > 0 ? JSON.stringify(input) : '(无参数)',
      '',
      '执行结果：',
      resultText,
      '',
      '请基于上述工具结果继续推进任务，不要重复调用同一工具。',
    ].join('\n');
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : String(err);
    return [
      `工具 ${toolName} 执行失败。`,
      '',
      '调用参数：',
      JSON.stringify(input),
      '',
      '错误：',
      errMsg,
      '',
      '请基于错误信息决定下一步操作。',
    ].join('\n');
  }
}

// info 审批通过后主动执行工具并构造继续消息
// info 纯确认类工具（askUserQuestion/confirmOperation）仅返回文本提示（不真实执行）；
// info 其余工具（含 forceApproval 的真实动作工具）主动执行并把结果回传模型
// info 解决"恢复对话不执行工具/tool-result 未回传 → 模型重新调用 → 二次弹审批"
async function executeApprovedToolAndBuildResumeMessage(
  topicId: string,
  toolName: string,
  toolArgs: Record<string, unknown> | undefined,
  updatedInput: Record<string, unknown> | undefined,
  rawTools: ContinueConversationParams['rawTools'],
  // info ALS 上下文：conversationId 用 topicId 兜底，保证 Feature 工具读到真实会话
  requestContext: Record<string, unknown>,
): Promise<string> {
  // info 合并用户审批时可能修改的入参
  const finalInput = { ...(toolArgs ?? {}), ...(updatedInput ?? {}) };

  // info 标记会话级已审批缓存（对 needsApprovalInput 类工具生效，同会话后续调用自动放行）
  markToolApproved(topicId, toolName);

  // info 优先从 rawTools 查找 AnyAgentTool 定义（自定义工具）
  const rawDef = rawTools?.find((t) => t.name === toolName);

  // info 纯确认类工具：仅返回文本提示，不真实执行（与 toolExecutor 白名单一致）
  if (CONFIRM_ONLY_TOOLS.has(toolName)) {
    return buildContinueMessageFromDecision(toolName, finalInput, undefined);
  }

  // info 执行入口：优先 AnyAgentTool.execute，回退 ToolRegistry 中注册的 SDK 工具（MCP/内置）
  if (rawDef) {
    // info ALS 包裹：主动执行发生在 streamChat 的 requestContext 之外，
    // info 重建 conversationId/tabId 上下文供 Feature 工具（如 Edge page_*）读取
    return runToolAndBuildMessage(toolName, finalInput, (input) =>
      runWithRequestContext(requestContext, () => rawDef.execute(input)),
    );
  }

  // info MCP / 内置工具：从 ToolRegistry 按名查找并执行 SDK 工具
  const entry = getToolRegistry().getByName(toolName);
  const sdkTool = entry?.tool as
    | { execute?: (input: Record<string, unknown>) => Promise<unknown> }
    | undefined;
  if (sdkTool?.execute) {
    return runToolAndBuildMessage(toolName, finalInput, sdkTool.execute);
  }

  // info 未找到工具 → 回退通用文本（与 toolExecutor 行为一致）
  aiLogger.warn(
    `[continueConversation] 未找到工具 "${toolName}"，无法主动执行，回退到通用消息`,
  );
  return buildContinueMessageFromDecision(toolName, finalInput, undefined);
}

// info 根据审批决策构造继续对话的消息
// info 已审批工具主动执行并把结果写入消息；被拒绝工具告知模型勿再调用
async function buildContinueMessage(
  decisions: ApprovalDecision[],
  topicId: string,
  rawTools: ContinueConversationParams['rawTools'],
  // info ALS 上下文（conversationId 等），透传给工具主动执行
  requestContext: Record<string, unknown>,
): Promise<string> {
  const approvedDecisions = decisions.filter((d) => d.approved);
  const rejectedDecisions = decisions.filter((d) => !d.approved);

  const parts: string[] = [];

  // info 已审批工具：主动执行并携带结果，避免模型重新调用同一工具导致二次审批
  for (const decision of approvedDecisions) {
    if (!decision.toolName) continue;
    const message = await executeApprovedToolAndBuildResumeMessage(
      topicId,
      decision.toolName,
      decision.toolArgs,
      decision.updatedInput,
      rawTools,
      requestContext,
    );
    parts.push(message);
  }

  // info 被拒绝工具：告知模型，防止其再次调用
  for (const decision of rejectedDecisions) {
    if (!decision.toolName) continue;
    parts.push(
      `用户拒绝了工具 ${decision.toolName} 的调用，请勿再次调用该工具。`,
    );
  }

  // info 无任何可处理决策时的通用回退
  if (parts.length === 0) {
    return '用户已响应，请基于上下文继续推进';
  }

  return parts.join('\n\n');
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
    contextMessages,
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
    // info 构造本轮继续消息（已审批工具主动执行 + 用户答案）
    // info ALS 上下文：conversationId 用 topicId，工具主动执行期间可读
    const continueMessage = await buildContinueMessage(
      decisions,
      topicId,
      rawTools,
      { conversationId: topicId },
    );

    // info 校验审批决策：全部拒绝时终止对话恢复，广播 done 收口 awaiting-approval 状态
    // info 避免模型在无工具调用上下文时盲目"继续推进"，也避免 topic 状态永久卡在 awaiting-approval
    const hasApprovedDecision = decisions.some((d) => d.approved);
    if (!hasApprovedDecision) {
      aiLogger.info(
        `[continueConversation] 审批均被拒绝，终止对话恢复: topicId=${topicId}`,
      );
      // info 收口锚点 execution（拒绝 → aborted），使 computeTopicStatus 能进入终态
      const rejectedAnchor = streamManager
        .getStream(topicId)
        ?.executions.get(executionId);
      if (rejectedAnchor && rejectedAnchor.status === 'awaiting-approval') {
        rejectedAnchor.status = 'aborted';
      }
      streamManager.updateStatus(topicId, 'done');
      await streamManager.broadcastDone(topicId, {
        topicId,
        executionId,
        finalMessage: {
          role: 'assistant',
          content: '用户已拒绝工具调用，本轮对话结束。',
        },
      });
      return;
    }

    // info 收口锚点 execution：审批决策已产生，旧 execution 的 awaiting-approval 使命完成
    // info 否则 computeTopicStatus 因旧 exec 永久返回 awaiting-approval，topic 状态无法进入终态
    const anchorExecution = streamManager
      .getStream(topicId)
      ?.executions.get(executionId);
    if (anchorExecution && anchorExecution.status === 'awaiting-approval') {
      anchorExecution.status = 'done';
    }

    // info 当前累积的助手回复文本（多轮叠加）
    let accumulatedText = previousText ?? '';

    // info 创建内部 AbortController — 可通过外部 signal 或 StreamManager.abort() 联动中止
    const internalController = new AbortController();

    // info 联动锚点 execution 的 abortController：审批等待期间用户停止时，同步中止续接流
    // info 锚点 execution 收口为 done/aborted 后，其 abortController 仍持有用户取消信号
    const anchorAbortSource = streamManager
      .getStream(topicId)
      ?.executions.get(executionId);
    if (anchorAbortSource) {
      anchorAbortSource.abortController.signal.addEventListener(
        'abort',
        () => {
          if (!internalController.signal.aborted) {
            internalController.abort(
              anchorAbortSource.abortController.signal.reason,
            );
          }
        },
        { once: true },
      );
    }

    // info 外部信号联动：外部 abort 时同步中止内部 controller
    if (abortSignal) {
      if (abortSignal.aborted) {
        internalController.abort(abortSignal.reason);
      } else {
        abortSignal.addEventListener(
          'abort',
          () => {
            internalController.abort(abortSignal.reason);
          },
          { once: true },
        );
      }
    }

    // info 审批恢复为单轮执行：每轮末尾必然 return
    // info （有待审批则等待用户再次响应进入本函数，无待审批则广播 done）
    // info 历史实现为 while 循环，但所有分支均 return，循环实为单轮伪循环，已简化消除歧义
    const currentSystemPrompt = systemPrompt;
    const currentAbortSignal = internalController.signal;
    const round = 1; // info 审批恢复为单轮执行（见上方简化说明）

    try {
      if (currentAbortSignal.aborted) {
        aiLogger.info('[continueConversation] 已中止，退出');
        return;
      }

      // info 本轮使用新 executionId，让渲染进程创建新 UI 消息
      // info 避免新旧流的 toolCallId 冲突（AI SDK 要求 toolCallId 在同一消息内唯一）
      const currentExecutionId = `${executionId}-continue-${round}`;

      aiLogger.info(
        `[continueConversation] 第 ${round} 轮对话: topicId=${topicId}, executionId=${currentExecutionId}`,
      );

      // info 创建新的执行单元（而非 resume 旧执行，避免 toolCallId 冲突）
      streamManager.createExecution(topicId, currentExecutionId);
      streamManager.updateStatus(topicId, 'streaming');

      // info 联动本轮 execution 的 abortController：StreamManager.abort() 中止本轮执行时同步中止内部 controller
      // info 修复 H2：streamChat 仅监听 internalController.signal，而 StreamManager.abort() 只触发 execution
      // info 的 abortController，此前两者无联动，导致审批恢复后的对话无法停止
      const currentExecution = streamManager
        .getStream(topicId)
        ?.executions.get(currentExecutionId);
      if (currentExecution) {
        currentExecution.abortController.signal.addEventListener(
          'abort',
          () => {
            if (!internalController.signal.aborted) {
              internalController.abort(
                currentExecution.abortController.signal.reason,
              );
            }
          },
          { once: true },
        );
      }

      try {
        // info 构建消息历史：优先使用审批前原始会话历史（contextMessages）
        // info 修复 B-P1-2：此前只传 accumulatedText（assistant 回复），模型看不到用户原始问题与中间轮次
        // info contextMessages 为空且 accumulatedText 非空时兜底追加 assistant 消息（兼容旧调用方）
        const messages: ModelMessage[] = [...(contextMessages ?? [])];
        if (accumulatedText && messages.length === 0) {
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
    } finally {
      // info 确保内部 AbortController 在退出时已中止，释放资源
      if (!internalController.signal.aborted) {
        internalController.abort('continue-conversation-completed');
      }
    }
  });
}
