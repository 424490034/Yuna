// info 共享 SSE 流式对话处理器 — 所有 Feature（终端/Edge/Desktop/Wallpaper）共用
// info 封装 while 循环 + registerApprovalWaiter + buildContinueMessageFromDecision 的完整审批流程
// info 各 Feature 在调用前只需完成自己特有的初始化（如终端 IPC 桥注册）

import type { ServerResponse } from 'http';
import type { FeatureAgent } from '../../../../aiRuntime/agents/shared/featureAgent';
import type { FeatureChatParams } from '../../../../aiRuntime/agents/shared/featureChatParams';
import type { EdgeChatSseEvent } from '../../../../aiRuntime/agents/edge/types';
import { aiLogger } from '../../../../logger';
import {
  registerApprovalWaiter,
  unregisterApprovalWaiter,
} from '../../../../aiRuntime/core/tools/approvalWaiter';
import { executeToolAndBuildResumeMessage } from '../../../../aiRuntime/core/tools/toolExecutor';
import { markToolApproved } from '../../../../aiRuntime/core/toolAdapter';
// info 出口剥离思考完整性字段（signature/redactedData 仅主进程回放消费）
import { stripThinkIntegrityFields } from './sseIntegrityStrip';

// info 将 SSE 事件序列化为标准 SSE 格式文本（序列化前剥离思考完整性字段，渲染侧只见 content）
function formatSseEvent(event: EdgeChatSseEvent): string {
  const data = JSON.stringify(stripThinkIntegrityFields(event));
  return `event: ${event.type}\ndata: ${data}\n\n`;
}

// info 共享 SSE 流式对话处理器
// info 各 Feature 调用前应已完成：SSE 响应头设置、AbortController 创建、feature 特有初始化
// info 审批等待通过 registerApprovalWaiter 实现，审批通过后用新的 user message 进入下一轮 agent.chat
// info 多轮循环直到无审批请求或对话自然结束（done/error）
// info initialParams 类型为 FeatureChatParams（通用基类型），终端/Edge/Desktop/Wallpaper 均兼容
export async function runFeatureChatStream(
  agent: FeatureAgent,
  initialParams: FeatureChatParams,
  conversationId: string,
  res: ServerResponse,
  abortController: AbortController,
  logPrefix: string,
): Promise<void> {
  // info 当前轮的对话参数，每轮审批通过后更新 message
  let currentParams: FeatureChatParams = initialParams;
  // info 对话轮次计数（日志用）
  let round = 0;

  try {
    // info 主循环：消费流 → 检测审批 → 等待用户响应 → 进入下一轮，直到 done/error 或 abort
    // info conversationActive 标志控制循环退出，所有终止路径将其置 false
    let conversationActive = true;
    while (conversationActive) {
      if (abortController.signal.aborted) {
        conversationActive = false;
        break;
      }

      round++;
      // info 本轮是否触发了审批请求
      let hasApprovalRequest = false;
      // info P0: 本轮是否收到 done/error 终止事件（专用标记，不依赖 conversationActive 副作用）
      // info 避免 res.end() → close → abortController.abort() 同步事件链导致状态判断不一致
      let receivedDoneOrError = false;
      let pendingToolName = '';
      let pendingToolArgs: Record<string, unknown> = {};

      // info 消费本轮 agent.chat 流，写入 SSE
      try {
        for await (const event of agent.chat(currentParams)) {
          if (abortController.signal.aborted) break;
          res.write(formatSseEvent(event));

          if (event.type === 'tool-approval-request') {
            // info SDK 已结束本步并发出了审批请求，break 内层 for-await 进入等待
            hasApprovalRequest = true;
            pendingToolName = event.toolName;
            pendingToolArgs =
              (event.providerMetadata?.args as Record<string, unknown>) ?? {};
            aiLogger.info(
              `[${logPrefix}] 审批请求（第 ${round} 轮）: toolName=${pendingToolName}`,
            );
            break;
          }

          if (event.type === 'done' || event.type === 'error') {
            receivedDoneOrError = true;
            aiLogger.info(`[${logPrefix}] SSE 流式对话完成（第 ${round} 轮）`);
            res.end();
            conversationActive = false;
            break;
          }
        }

        // info 流自然结束且无审批触发（无 done/error）→ 模型返回为空（限流/配额耗尽）
        // info 写 fallback error SSE，避免前端永远挂起
        if (
          !hasApprovalRequest &&
          !receivedDoneOrError &&
          !abortController.signal.aborted
        ) {
          aiLogger.warn(
            `[${logPrefix}] 第 ${round} 轮流自然结束，无 done/error 事件，注入 fallback error`,
          );
          if (!res.writableEnded) {
            res.write(
              formatSseEvent({
                type: 'error',
                message: 'AI 回复为空，请检查账户状态后重试',
                code: 'AI_EMPTY_RESPONSE',
              }),
            );
            res.end();
          }
          conversationActive = false;
          break;
        }
      } catch (error) {
        const errMsg = error instanceof Error ? error.message : String(error);
        // info M3: 用户取消（AbortError）时不写错误 SSE，静默结束响应
        // info 避免前端把"用户主动停止"误显示为对话异常
        if (
          abortController.signal.aborted ||
          (error as Error).name === 'AbortError'
        ) {
          aiLogger.info(`[${logPrefix}] 用户取消（第 ${round} 轮），静默结束`);
          if (!res.writableEnded) res.end();
          conversationActive = false;
          break;
        }
        aiLogger.error(`[${logPrefix}] 对话异常（第 ${round} 轮）: ${errMsg}`);
        if (!res.writableEnded) {
          res.write(
            formatSseEvent({
              type: 'error',
              message: errMsg,
              code: 'AI_CHAT_FAILED',
            }),
          );
          res.end();
        }
        conversationActive = false;
        break;
      }

      if (abortController.signal.aborted) {
        if (!res.writableEnded) res.end();
        conversationActive = false;
        break;
      }

      // info 本轮有审批请求 → 等待用户审批
      if (hasApprovalRequest) {
        aiLogger.info(`[${logPrefix}] 进入审批等待（第 ${round} 轮）`);
        let approvalResult;
        try {
          approvalResult = await registerApprovalWaiter(
            conversationId,
            abortController.signal,
          );
        } catch (waitErr) {
          // info AbortError 是正常取消，其余为异常
          if ((waitErr as Error).name !== 'AbortError') {
            aiLogger.error(
              `[${logPrefix}] 审批等待失败: ${waitErr instanceof Error ? waitErr.message : String(waitErr)}`,
            );
          }
          unregisterApprovalWaiter(conversationId);
          if (!res.writableEnded) {
            res.write(
              formatSseEvent({
                type: 'error',
                message: '审批等待异常，请重试',
                code: 'APPROVAL_WAIT_FAILED',
              }),
            );
            res.end();
          }
          conversationActive = false;
          break;
        }

        if (approvalResult.approved) {
          // info 审批通过：标记会话级缓存 + 主动执行工具并构造包含结果的继续消息
          // info 主动执行避免"模型不知道工具状态、反复调用同工具"的死循环
          markToolApproved(conversationId, pendingToolName);
          const continueMessage = await executeToolAndBuildResumeMessage(
            agent,
            currentParams as unknown as Record<string, unknown>,
            pendingToolName,
            pendingToolArgs,
            approvalResult.updatedInput,
          );
          aiLogger.info(
            `[${logPrefix}] 审批通过，继续消息（第 ${round} 轮 → 第 ${round + 1} 轮）: ${continueMessage.slice(0, 100)}`,
          );
          // info 用继续消息覆盖原 user message，保留其他上下文（cwd/terminalKey 等）
          // info 历史由 Agent.chat 内部从 sessionManager 回读 DB（单一权威源），无需在此注入
          // info skipUserPersist：续轮继续消息为合成上下文，不落库
          currentParams = {
            ...currentParams,
            message: continueMessage,
            skipUserPersist: true,
          };
          continue;
        }

        // info 审批被拒绝：写入 SSE 后结束
        aiLogger.info(`[${logPrefix}] 审批被拒绝，终止对话`);
        if (!res.writableEnded) {
          res.write(
            formatSseEvent({
              type: 'error',
              message: '用户已拒绝工具执行',
              code: 'TOOL_APPROVAL_DENIED',
            }),
          );
          res.end();
        }
        conversationActive = false;
        break;
      }

      // info 无审批请求、无 done/error 且未 abort → 流意外结束（不应发生但兜底关闭 SSE）
      if (!receivedDoneOrError) {
        aiLogger.warn(
          `[${logPrefix}] 第 ${round} 轮流自然结束，无 done/error 事件`,
        );
        if (!res.writableEnded) {
          res.end();
        }
        conversationActive = false;
        break;
      }
      // info 已通过 done/error 正常结束，跳过兜底
      conversationActive = false;
      break;
    }

    // info 循环退出（abort 或异常）— 兜底关闭 SSE 响应
    if (!res.writableEnded) {
      res.end();
    }
  } catch (outerError) {
    const errMsg =
      outerError instanceof Error ? outerError.message : String(outerError);
    aiLogger.error(`[${logPrefix}] 外层异常: ${errMsg}`);
    unregisterApprovalWaiter(conversationId);
    if (!res.writableEnded) {
      res.write(
        formatSseEvent({
          type: 'error',
          message: errMsg,
          code: 'AI_CHAT_FAILED',
        }),
      );
      res.end();
    }
  }
}
