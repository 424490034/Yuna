// info AgentChatContextProvider - Agent Session 会话调度策略
// info 处理 agent-session:<id> 主题的流式对话请求
// info busy 时走 steer 入队分支，非 busy 时走 beginTurn + 流消费分支

import { getAgentSessionRuntimeService } from '../../../agentSession/AgentSessionRuntimeService';
import {
  extractAgentSessionId,
  isAgentSessionTopic,
} from '../../../agentSession/topic';
import { getStreamManager } from '../index';
import { convertUIMessageChunkToChatChunk } from '../chunkConverter';
import { validateConversationGreeting } from '../../../../../../shared/ai/conversationGreeting';
import type { StreamListener } from '../types';
import type {
  ChatContextProvider,
  PreparedDispatch,
  PreparedModel,
  UnifiedStreamRequest,
} from './ChatContextProvider';

// info 生成 UUID v4（兼容 Node.js 和浏览器环境）
function generateUUID(): string {
  if (
    typeof crypto !== 'undefined' &&
    typeof crypto.randomUUID === 'function'
  ) {
    return crypto.randomUUID();
  }
  // info 降级实现
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

// info 验证会话问候语（来自 shared/ai/conversationGreeting）
// info 过滤格式控制字符、表情符号、Markdown 标记、URL 等不安全内容
// info 在 beginTurn 前调用，确保问候语上下文安全
export function sanitizeGreetingContext(raw?: string): string {
  return validateConversationGreeting(raw);
}

// info AgentChatContextProvider 实现
export class AgentChatContextProvider implements ChatContextProvider {
  readonly name = 'agent-session';

  // info 判断是否能处理该 topicId
  canHandle(topicId: string): boolean {
    return isAgentSessionTopic(topicId);
  }

  // info 准备调度 - 根据 busy 状态走 steer 或 beginTurn 分支
  async prepareDispatch(
    subscriber: StreamListener,
    req: UnifiedStreamRequest,
  ): Promise<PreparedDispatch> {
    if (req.trigger !== 'submit-message') {
      throw new Error(
        `Agent sessions only support 'submit-message' (got '${req.trigger}')`,
      );
    }

    // info submit-message trigger 必须携带 userMessage
    if (!req.userMessage) {
      throw new Error('userMessage is required for submit-message trigger');
    }

    const userMessage = req.userMessage;

    const sessionId = extractAgentSessionId(req.topicId);
    const service = getAgentSessionRuntimeService();

    // info busy 判定 - 使用 runtime entry 的权威状态而非 StreamManager.hasLiveStream
    // info 因为 hasLiveStream 在 inter-turn drain 窗口期为 false，但 entry 可能仍在转换中
    if (service.isSessionBusy(sessionId)) {
      // info busy 分支：steer 入队
      // info 排队用户消息到 runtime 的 pendingTurns
      const userMessageId = generateUUID();
      service.enqueueUserMessage(sessionId, userMessage);

      return {
        topicId: req.topicId,
        models: [],
        listeners: [subscriber],
        userMessageId,
        pendingSteerUserMessageId: userMessageId,
        // info 捕获 steer 时的推理选择，供延续轮次继承
        pendingSteerReasoningEffort: req.reasoningEffort,
        isMultiModel: false,
      };
    }

    // info 非 busy 分支：开始新轮次
    // info subscriber 由 unifiedStreamChat handler 注册到 StreamManager
    // info manager.send 会将 prepared.listeners 中的 listener 注册到 StreamManager
    const agentId = req.agentSessionParams?.agentId ?? '';
    const agentType = req.agentSessionParams?.agentType ?? 'claudeCode';

    const { turnId, abortController } = service.beginTurn({
      sessionId,
      topicId: req.topicId,
      agentId,
      agentType,
      userMessage,
    });

    // info 构造执行单元 ID
    const executionId = `agent-turn-${turnId}`;

    // info 构造启动函数 - 消费 openTurnStream 并广播到 StreamManager
    const start = async (): Promise<void> => {
      const streamManager = getStreamManager();
      const stream = service.openTurnStream(sessionId);
      const reader = stream.getReader();

      // info H3: 流空闲超时（毫秒）— driver 挂起时防止 start() 永久挂起导致应用退出卡死
      // info 语义对齐 cherry AiStreamManager：空闲按 chunk 重置；默认 30 分钟（cherry DEFAULT_TIMEOUT），
      // info 慢首包后端（中转网关 + 巨型系统提示词 TTFT 可达 30s+）不应被秒级守卫误杀
      const DEFAULT_IDLE_TIMEOUT_MS = 30 * 60 * 1000;
      // info 审批等待延长边界（cherry approvalIdleTimeoutMs）：tool-approval-request 之后
      // info 用户决策期间无 chunk 属合法长等待，切换到延长边界防止审批会话被空闲守卫终止
      const APPROVAL_IDLE_TIMEOUT_MS = 2 * 60 * 60 * 1000;

      // info 当前生效的空闲超时：审批请求后切换延长边界，下一个常规 chunk 恢复默认
      let idleTimeoutMs = DEFAULT_IDLE_TIMEOUT_MS;

      // info H3: 带超时的 read — 超时抛出错误，由 catch 分支取消底层流终止挂起的 turn
      const readWithTimeout = async () => {
        let timeoutId: ReturnType<typeof setTimeout> | undefined;
        try {
          return await Promise.race([
            reader.read(),
            new Promise<never>((_, reject) => {
              timeoutId = setTimeout(() => {
                reject(
                  new Error(
                    `Agent 流响应超时（${Math.round(idleTimeoutMs / 1000)} 秒无数据）`,
                  ),
                );
              }, idleTimeoutMs);
              timeoutId.unref?.();
            }),
          ]);
        } finally {
          if (timeoutId !== undefined) clearTimeout(timeoutId);
        }
      };

      try {
        // info 用户停止（execution abort 反向传播）时取消底层流,立即终止挂起的 turn
        // info 避免 start() 继续消费空流直到空闲超时或 turn 自然结束
        abortController.signal.addEventListener(
          'abort',
          () => {
            void reader.cancel().catch(() => {});
          },
          { once: true },
        );

        // info 消费流循环
        // eslint-disable-next-line no-constant-condition
        while (true) {
          const { done, value } = await readWithTimeout();
          if (done) break;
          // info 空闲边界按 chunk 类型切换（cherry 同款）：审批请求后用户决策期属合法长等待，
          // info 切到审批延长边界；其余 chunk 恢复默认边界
          idleTimeoutMs =
            value.type === 'tool-approval-request'
              ? APPROVAL_IDLE_TIMEOUT_MS
              : DEFAULT_IDLE_TIMEOUT_MS;
          // info 转换 UIMessageChunk 到 ChatChunk 并广播
          const chatChunk = convertUIMessageChunkToChatChunk(value);
          if (chatChunk) {
            streamManager.broadcastChunk(req.topicId, executionId, {
              topicId: req.topicId,
              executionId,
              chunk: chatChunk,
            });
          }
        }
        // info 流正常结束
        await streamManager.broadcastDone(req.topicId, {
          topicId: req.topicId,
          executionId,
          finalMessage: { role: 'assistant', content: '' },
        });
      } catch (error) {
        // info H3: 超时/异常时取消底层流，触发 runtime 终止挂起的 turn（driver 进程回收）
        await reader.cancel().catch(() => {});
        // info 流错误
        await streamManager.broadcastError(req.topicId, {
          topicId: req.topicId,
          executionId,
          error: error instanceof Error ? error : new Error(String(error)),
        });
      } finally {
        reader.releaseLock();
      }
    };

    const model: PreparedModel = {
      modelId: agentId || 'agent-session',
      executionId,
      start,
      abortController,
    };

    return {
      topicId: req.topicId,
      models: [model],
      listeners: [subscriber],
      // info 单模型调度标记一个稳定的兄弟组 ID（基于 turnId 时间戳）
      // info 未来扩展多模型并行时多个 Provider 返回的 models 共享同一 groupId
      siblingsGroupId: Date.now(),
      isMultiModel: false,
    };
  }
}

// info 单例导出
export const agentChatContextProvider = new AgentChatContextProvider();
