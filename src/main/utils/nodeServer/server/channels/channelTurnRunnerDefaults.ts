/**
 * channelTurnRunnerDefaults — 单轮执行器默认依赖装配
 *
 * 惰性加载线程服务、聊天 RPC、无头策略与工具门，避免模块初始化耦合；
 * 附件摄取优先消费 Phase 2b 引用分片，缺失时降级为文本提示。
 */

import type { InboundMessage } from './types';
import type {
  ChannelAttachmentIngestResult,
  ChannelTurnRunnerDeps,
} from './channelTurnRunnerTypes';
import { resolveChannelBotProfile } from './channelBotContext';
import { guardChannelToolFileAccess } from './security/WorkspaceFileGuard';
import {
  buildAttachmentFallback,
  hasRawAttachmentParts,
} from './channelTurnPromptCore';
import { ingestChannelAttachmentsForTurn } from './ChannelAttachmentTurnBridge';
import { CHANNEL_TURN_TIMEOUT_MS, ChannelTurnEventBridge } from './ChannelTurnEventBridge';

/** 默认附件摄取：优先 Phase 2b 引用文本，其次原始附件降级 */
async function defaultIngestAttachments(
  message: InboundMessage,
): Promise<ChannelAttachmentIngestResult | null> {
  const referenced = await ingestChannelAttachmentsForTurn(message);
  if (referenced) {
    return { text: referenced };
  }
  if (hasRawAttachmentParts(message)) {
    return { text: buildAttachmentFallback(message) };
  }
  return null;
}

/** 构造默认依赖 */
export function createChannelTurnRunnerDeps(): ChannelTurnRunnerDeps {
  return {
    resolveProfile: (config) => resolveChannelBotProfile({ config }),
    resolveThread: async (input) => {
      const { channelThreadService } = await import(
        './threads/ChannelThreadService'
      );
      return channelThreadService.resolveOrCreate(input);
    },
    runChatRpcAction: async (action, args, yunaWinId) => {
      const { runChatRpcAction } = await import('../ideAsync/chatRpc');
      return runChatRpcAction(action, args, yunaWinId);
    },
    setHeadlessTurnPolicy: async (threadId, policy) => {
      const { setHeadlessTurnPolicy } = await import(
        '../ideAsync/headlessTurnPolicy'
      );
      setHeadlessTurnPolicy(threadId, policy);
    },
    clearHeadlessTurnPolicy: async (threadId) => {
      const { clearHeadlessTurnPolicy } = await import(
        '../ideAsync/headlessTurnPolicy'
      );
      clearHeadlessTurnPolicy(threadId);
    },
    markExternalHostThread: async (threadId) => {
      const { setAutonomousTurnDeferral } = await import(
        '../../../aiRuntime/ide/chat/ideAsyncJobs'
      );
      setAutonomousTurnDeferral(threadId, true);
    },
    createHeadlessGate: async (policy, workspaceRoots) => {
      const { createChannelHeadlessGate } = await import(
        '../../../aiRuntime/ide/chat/channelHeadlessGateCore'
      );
      const { readIdeInteractionSettings } = await import(
        '../../../aiRuntime/ide/chat/ideChatService'
      );
      const base = createChannelHeadlessGate(
        readIdeInteractionSettings(),
        policy ?? undefined,
      );
      return async (toolName, toolInput) => {
        const decision = await base(toolName, toolInput);
        if (!decision.proceed) {
          return decision;
        }
        const record =
          toolInput && typeof toolInput === 'object' && !Array.isArray(toolInput)
            ? (toolInput as Record<string, unknown>)
            : {};
        return guardChannelToolFileAccess({
          toolName,
          input: record,
          workspaceRoots,
        });
      };
    },
    loadAgentSystemPrompt: async (agentId) => {
      try {
        const { agentService } = await import('../../services/agentService');
        const config = await agentService.getAgentConfig(agentId);
        return config?.systemPrompt ?? '';
      } catch {
        return '';
      }
    },
    createBridge: (options) => new ChannelTurnEventBridge(options),
    ingestAttachments: defaultIngestAttachments,
    // info 入口收口：渠道消息先投放为 Super-agent Trigger（动态加载，失败静默）
    recordSuperAgentTrigger: (message, accountId) => {
      void import('../../../aiRuntime/superagent/channelTriggerBridge')
        .then(({ recordChannelTrigger }) => {
          recordChannelTrigger(message, accountId);
        })
        .catch(() => undefined);
    },
    sendFallback: async (adapter, chatId, text) => {
      try {
        await adapter.send({
          channelType: adapter.channelType,
          externalChatId: chatId,
          content: { type: 'text', text },
          isStreaming: false,
          // info 兜底错误提示不合成语音
          suppressVoice: true,
        });
      } catch {
        // info 兜底发送失败静默
      }
    },
    timeoutMs: CHANNEL_TURN_TIMEOUT_MS,
  };
}
