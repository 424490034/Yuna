/**
 * ChannelTurnRunner — 渠道线程单轮执行器
 *
 * 负责入站文本整理、配置与白名单校验、线程绑定解析、提示词与无头策略装配，
 * 订阅线程事件并调用 chat:send 发起当前轮次。
 */

import type { ToolSet } from 'ai';
import type { ChannelConfig, InboundMessage } from './types';
import type { BotRuntimeProfile } from '../../../aiRuntime/ide/chat/botRuntimeCore';
import {
  buildBotOrchestrationPromptFragment,
  isOrchestrationUserAllowed,
  isUserAllowedByBotProfile,
} from '../../../aiRuntime/ide/chat/botRuntimeCore';
import { resolveInboundChatKind } from './channelChatKindCore';
import { readChannelAttachmentRefs } from './ChannelAttachmentTurnBridge';
import { buildChannelOrchestrationTools } from './orchestration/channelOrchestrationTools';
import {
  buildChannelTurnSystemPrompt,
  extractInboundText,
  wrapExternalContentIfNeeded,
} from './channelTurnPromptCore';
import type {
  ChannelAttachmentIngestResult,
  ChannelTurnBridgeHandle,
  ChannelTurnRunInput,
  ChannelTurnRunResult,
  ChannelTurnRunnerDeps,
} from './channelTurnRunnerTypes';
import { createChannelTurnRunnerDeps } from './channelTurnRunnerDefaults';
import {
  CHANNEL_TURN_ERROR_TEXT,
  CHANNEL_TURN_TIMEOUT_MS,
} from './ChannelTurnEventBridge';
import { aiLogger } from '../../../logger';

export { buildChannelTurnSystemPrompt } from './channelTurnPromptCore';
export type {
  ChannelAttachmentIngestResult,
  ChannelAttachmentIngestor,
  ChannelTurnBridgeHandle,
  ChannelTurnBridgeOptions,
  ChannelTurnRunInput,
  ChannelTurnRunResult,
  ChannelTurnRunnerDeps,
} from './channelTurnRunnerTypes';

/** 渠道线程单轮执行器 */
export class ChannelTurnRunner {
  /** 合并后的依赖 */
  private readonly deps: ChannelTurnRunnerDeps;

  constructor(deps: Partial<ChannelTurnRunnerDeps> = {}) {
    this.deps = { ...createChannelTurnRunnerDeps(), ...deps };
  }

  /**
   * 旁路收口：把本轮入站消息投放为 Super-agent Trigger。
   * 失败只记日志，绝不改变本轮对话的既有行为。
   */
  private recordTrigger(message: InboundMessage, config: ChannelConfig): void {
    if (!this.deps.recordSuperAgentTrigger) {
      return;
    }
    try {
      this.deps.recordSuperAgentTrigger(message, config.accountId);
    } catch (err) {
      aiLogger.warn(`[ChannelTurnRunner] Trigger 收口失败: ${String(err)}`);
    }
  }

  /** 解析附件内容：优先注入实现，缺省为空 */
  private async resolveAttachments(
    message: InboundMessage,
  ): Promise<ChannelAttachmentIngestResult> {
    if (!this.deps.ingestAttachments) {
      return {};
    }
    try {
      const result = await this.deps.ingestAttachments(message);
      return result ?? {};
    } catch (err) {
      aiLogger.warn(`[ChannelTurnRunner] 附件摄取失败: ${String(err)}`);
      return {};
    }
  }

  /** 构造 chat:send 载荷 */
  private buildChatPayload(params: {
    threadId: string;
    visibleText: string;
    profile: BotRuntimeProfile;
    message: InboundMessage;
    parts: unknown[];
  }): Record<string, unknown> {
    const { threadId, visibleText, profile, message, parts } = params;
    const modelText = wrapExternalContentIfNeeded(visibleText, {
      chatId: message.externalChatId,
      userId: message.externalUserId,
      userName: message.senderName ?? 'Unknown',
      channelType: message.channelType,
    });
    return {
      threadId,
      text: visibleText,
      modelText,
      ...(parts.length > 0 ? { parts } : {}),
      ...(profile.model ? { modelId: profile.model } : {}),
      featureType: 'app',
      ...(profile.agentId
        ? { featureContext: { agentId: profile.agentId } }
        : {}),
    };
  }

  /** 执行单轮 */
  async run(input: ChannelTurnRunInput): Promise<ChannelTurnRunResult> {
    const { message, config, adapter } = input;
    // info 入口收口：本轮消息先投放为 Super-agent Trigger（旁路记账，不影响原链路）
    this.recordTrigger(message, config);
    const attachment = await this.resolveAttachments(message);
    const attachmentText = attachment.text?.trim() ?? '';
    const parts = attachment.parts ?? [];
    const visibleText =
      [extractInboundText(message), attachmentText]
        .filter((part) => part.trim() !== '')
        .join('\n\n')
        .trim() || (parts.length > 0 ? '[用户发送了附件]' : '');
    if (!visibleText) {
      return { ok: false, reason: 'empty' };
    }

    let threadId = '';
    try {
      // info 入站配置已由注册表合并（内存 + SQLite），此处解析档案并校验白名单
      const { profile } = await this.deps.resolveProfile(config);
      if (!isUserAllowedByBotProfile(profile, message.externalUserId)) {
        aiLogger.warn(
          `[ChannelTurnRunner] 用户未在白名单内: ${message.channelType}/${message.externalUserId}`,
        );
        return { ok: false, reason: 'rejected' };
      }

      const chatKind = resolveInboundChatKind(message);
      const orchestrationAllowed =
        chatKind === 'direct' &&
        isOrchestrationUserAllowed(profile, message.externalUserId);
      const controlRoomRoot =
        chatKind === 'direct'
          ? profile.supervisorWorkspaceRoot || profile.defaultWorkspaceRoot
          : '';

      const binding = await this.deps.resolveThread({
        channelType: message.channelType,
        accountId: config.accountId,
        externalChatId: message.externalChatId,
        chatKind,
        defaultWorkspaceRoot: controlRoomRoot,
        // info 编排目标工作区由会话 API 选择，不再作为渠道线程的文件工具候选根
        workspaceRoots: [],
      });
      threadId = binding.threadId;
      // info 渠道线程为外部宿主：无客户端 prompt 时后台结果暂存到下一轮，不自动开轮
      await this.deps.markExternalHostThread(threadId);

      const agentPrompt =
        !profile.systemPrompt && profile.agentId
          ? await this.deps.loadAgentSystemPrompt(profile.agentId)
          : '';
      // info 渠道 agent 只在自己的控制室/群沙箱读写文件；目标工作区只通过会话推进
      const runtimeRoots = binding.workspaceRoot ? [binding.workspaceRoot] : [];
      const runtimeProfile = {
        ...profile,
        defaultWorkspaceRoot: binding.workspaceRoot,
        workspaceRoots: runtimeRoots,
      };
      const baseSystemPrompt = buildChannelTurnSystemPrompt(
        runtimeProfile,
        agentPrompt,
        // info 本轮携带文件附件时注入转换回发指引（配合 send_file_to_channel 工具）
        {
          hasFileAttachment: readChannelAttachmentRefs(message.rawMetadata).some(
            (ref) => ref.kind === 'file_ref',
          ),
        },
      );
      const systemPrompt = orchestrationAllowed
        ? `${baseSystemPrompt}\n\n${buildBotOrchestrationPromptFragment()}`
        : baseSystemPrompt;
      const gate = await this.deps.createHeadlessGate(
        profile.policy,
        runtimeRoots,
      );
      // info 渠道专属工具集按当前配置与用户角色即时构建
      const builtTools = adapter.buildAgentTools?.(config, message);
      // info 私聊编排工具在服务端二次校验会话类型与用户白名单
      const orchestrationTools = orchestrationAllowed
        ? buildChannelOrchestrationTools({
            accountId: config.accountId,
            message,
            profile,
            chatKind,
            supervisorThreadId: binding.threadId,
          })
        : null;
      const mergedTools: Record<string, unknown> = orchestrationTools
        ? { ...(builtTools ?? {}), ...orchestrationTools }
        : { ...(builtTools ?? {}) };
      const channelTools =
        Object.keys(mergedTools).length > 0
          ? orchestrationTools
            ? (mergedTools as unknown as ToolSet)
            : builtTools ?? undefined
          : undefined;
      await this.deps.setHeadlessTurnPolicy(threadId, {
        headlessToolGate: gate,
        systemPromptOverride: systemPrompt,
        suppressAutoContinuation: true,
        ...(channelTools ? { channelTools } : {}),
      });

      const bridge = this.deps.createBridge({
        threadId,
        yunaWinId: binding.yunaWinId,
        externalChatId: message.externalChatId,
        adapter,
        timeoutMs: this.deps.timeoutMs ?? CHANNEL_TURN_TIMEOUT_MS,
      });
      const payload = this.buildChatPayload({
        threadId,
        visibleText,
        profile,
        message,
        parts,
      });
      await this.dispatchTurn(bridge, payload, binding.yunaWinId);
      const result = await bridge.completion;
      return {
        ok: result.ok,
        reason: result.ok ? 'completed' : 'failed',
        threadId,
      };
    } catch (err) {
      aiLogger.error(`[ChannelTurnRunner] 单轮执行失败: ${String(err)}`);
      await this.deps.sendFallback(
        adapter,
        message.externalChatId,
        CHANNEL_TURN_ERROR_TEXT,
      );
      return {
        ok: false,
        reason: 'failed',
        ...(threadId ? { threadId } : {}),
      };
    } finally {
      if (threadId) {
        await this.deps.clearHeadlessTurnPolicy(threadId);
      }
    }
  }

  /** 派发 chat:send，失败时以错误兜底收敛 */
  private async dispatchTurn(
    bridge: ChannelTurnBridgeHandle,
    payload: Record<string, unknown>,
    yunaWinId: string,
  ): Promise<void> {
    let response: { ok: boolean } | null = null;
    try {
      response = await this.deps.runChatRpcAction(
        'chat:send',
        [payload],
        yunaWinId,
      );
    } catch (err) {
      aiLogger.warn(`[ChannelTurnRunner] chat:send 调用失败: ${String(err)}`);
      bridge.fail();
    }
    if (response && !response.ok) {
      bridge.fail();
    }
  }
}

/** 默认单例 */
export const channelTurnRunner = new ChannelTurnRunner();
