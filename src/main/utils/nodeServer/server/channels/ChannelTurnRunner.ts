/**
 * ChannelTurnRunner — 渠道线程单轮执行器
 *
 * 负责入站文本整理、配置与白名单校验、线程绑定解析、提示词与无头策略装配，
 * 订阅线程事件并调用 chat:send 发起当前轮次。
 */

import type { InboundMessage } from './types';
import type { BotRuntimeProfile } from '../../../aiRuntime/ide/chat/botRuntimeCore';
import {
  isUserAllowedByBotProfile,
  resolveBotWorkspaceRoots,
} from '../../../aiRuntime/ide/chat/botRuntimeCore';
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

      const binding = await this.deps.resolveThread({
        channelType: message.channelType,
        accountId: config.accountId,
        externalChatId: message.externalChatId,
        defaultWorkspaceRoot: profile.defaultWorkspaceRoot,
        workspaceRoots: resolveBotWorkspaceRoots(profile),
      });
      threadId = binding.threadId;

      const agentPrompt =
        !profile.systemPrompt && profile.agentId
          ? await this.deps.loadAgentSystemPrompt(profile.agentId)
          : '';
      const systemPrompt = buildChannelTurnSystemPrompt(profile, agentPrompt);
      const gate = await this.deps.createHeadlessGate(
        profile.policy,
        resolveBotWorkspaceRoots(profile),
      );
      // info 渠道专属工具集按当前配置与用户角色即时构建
      const builtTools = adapter.buildAgentTools?.(config, message);
      const channelTools =
        builtTools && Object.keys(builtTools).length > 0 ? builtTools : undefined;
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
