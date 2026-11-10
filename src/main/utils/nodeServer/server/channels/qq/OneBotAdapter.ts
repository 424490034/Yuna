// src/main/utils/nodeServer/server/channels/qq/OneBotAdapter.ts
// info OneBot 桥接适配器：反向 WS 接入协议端，复用统一入站桥与线程轮次底座

import path from 'node:path';

import type { ToolSet } from 'ai';
import { app } from 'electron';

import {
  ChannelAdapter,
  ONEBOT_CAPABILITY,
  type ChannelConfig,
  type ChannelHealth,
  type ChannelSendResult,
  type InboundMessage,
  type OutboundContent,
  type OutboundMessage,
} from '../types';
import { readFilePayload } from '../ChannelFileReplyCore';
import { buildChannelFileReplyTools } from '../channelFileReplyTools';
import { ingestAdapterMessage } from '../ChannelIngressBridge';
import { channelLogBuffer } from '../ChannelLogBuffer';
import { aiLogger } from '../../../../logger';
import {
  decideInbound,
  isMentionedInText,
  maskQqId,
  resolveRoles,
} from './onebot/onebotSecurityCore';
import {
  createApprovalBridge,
  type ApprovalBridge,
} from './onebot/onebotApprovalBridge';
import { parseCommand } from './onebot/onebotApprovalBridgeCore';
import { maybeHandleGroupAdminCommand } from './onebot/onebotGroupAdminCommands';
import { maybeHandleOperationsCommand } from './onebot/onebotOperationsCommands';
import { maybeHandleReminderCommand } from './onebot/onebotReminderBridge';
import { decideJoinApproval } from './onebot/onebotJoinApproval';
import { parseGroupAdminCommand } from './onebot/onebotGroupAdminCore';
import {
  DEFAULT_TOKEN_SAVING_THRESHOLD,
  resolveOneBotRole,
} from './onebot/onebotFeatureGateCore';
import { createOneBotAgentToolSet } from './onebot/onebotAgentTools';
import {
  decideOneBotWake,
  OneBotWakeBuffer,
  withBufferedContext,
} from './onebot/onebotWakeCore';
import type { ChannelInteractionRelayRequest } from '../channelTurnBridgeCore';
import { buildChannelThreadWindowId } from '../threads/channelThreadCore';
import { splitOutboundMessage as splitOutboundText } from './onebot/onebotMessageSplit';
import {
  extractPlainText,
  isEventFrame,
  type OneBotEventFrame,
} from './onebot/onebotProtocol';
import { createOneBotWsServer, type OneBotWsServerInstance } from './onebot/OneBotWsServer';
import { readRiskAcknowledged } from './onebot/onebotRiskGate';
import {
  ONEBOT_DEFAULT_SPAM_MAX_MESSAGES,
  ONEBOT_DEFAULT_SPAM_WINDOW_MS,
  ONEBOT_QUIET_NOTICE_TEXT,
  type OneBotConfig,
} from './onebot.types';
import {
  createSpamGuard,
  formatRecallEcho,
  isQuietHours,
  maskSensitiveWords,
  type SpamGuard,
} from './onebot/onebotGovernanceCore';
import {
  extractForwardIds,
  parseInboundToMessage,
  parseOneBotConfig,
  resolveOneBotSttTier,
} from './onebot/onebotAdapterCore';
import { fetchForwardText } from './onebot/onebotForwardFetch';
import {
  extractVoiceSegments,
  resolveVoiceAudio,
  transcribeVoiceSegments,
  VOICE_DISABLED_HINT,
} from './onebot/onebotVoiceInbound';
import { sendVoiceReply } from './onebot/onebotVoiceReply';
import {
  appendHistoryEntry,
  findByMessageId,
  ONEBOT_HISTORY_RETENTION_DAYS,
  pruneExpired,
  type OneBotHistoryEntry,
} from './onebot/onebotHistoryStore';
import {
  formatHistorySearchReply,
  HISTORY_SEARCH_DISABLED_TEXT,
  parseHistoryFindKeyword,
  searchHistory,
} from './onebot/onebotHistorySearch';
import { transcribeWithLocalStt } from '../../../../aiRuntime/ide/voice/localSttRuntime';
import { localSttDownloadService } from '../../../../aiRuntime/inference/LocalSttDownloadService';
import { checkApprovalRelayRoles } from '../../../../../../shared/ide/onebotApprovalRoles';
import { CACHE_PATH } from '../../../../../config/folderAssets';

// info 日志前缀
const LOG_PREFIX = '[OneBotAdapter]';

// info /找 检索回溯天数
const HISTORY_SEARCH_DAYS = 7;

// info /找 回复条数上限
const HISTORY_SEARCH_REPLY_LIMIT = 5;

// info OneBot 桥接适配器
export class OneBotAdapter extends ChannelAdapter {
  public readonly channelType = 'onebot';
  public readonly capabilities = ONEBOT_CAPABILITY;

  // info 渠道配置
  private config: ChannelConfig | null = null;
  // info 归一后的桥接配置
  private onebotConfig: OneBotConfig | null = null;
  // info 反向 WS 服务端
  private wsServer: OneBotWsServerInstance | null = null;
  // info 刷屏守卫（按需惰性创建）
  private spamGuard: SpamGuard | null = null;
  // info 省 token 唤醒缓冲
  private readonly wakeBuffer = new OneBotWakeBuffer();
  // info 审批/提问卡片转发桥（开关开启时创建）
  private approvalBridge: ApprovalBridge | null = null;
  // info 渠道专用窗口 id（回填 RPC 用）
  private channelWindowId = '';
  // info 时间源（测试可注入）
  private clock: () => number = () => Date.now();

  // info 启动：校验风险标记 → 起服务端 → 接线事件
  async start(config: ChannelConfig): Promise<void> {
    this.config = config;
    if (!readRiskAcknowledged()) {
      throw new Error('OneBot 属进阶功能，需先在面板确认风险（riskAcknowledged）');
    }
    this.onebotConfig = parseOneBotConfig(config);
    this.spamGuard = null;
    await this.disposeApprovalBridge();
    // info 审批转发开启但无角色：启动即告警，避免转发后无人可处理
    const roleCheck = checkApprovalRelayRoles({
      enabled: this.onebotConfig.approvalRelayEnabled,
      ownerIds: this.onebotConfig.ownerIds,
      adminIds: this.onebotConfig.adminIds,
    });
    if (!roleCheck.ok) {
      this.logToBuffer('warn', roleCheck.warning ?? '审批转发缺少可操作角色');
    }
    this.channelWindowId = buildChannelThreadWindowId(this.channelType, config.accountId);
    this.approvalBridge = this.createApprovalBridgeForConfig();
    await this.pruneHistoryOnStart(config.accountId);
    const options = this.onebotConfig;
    // info 启动失败时显式回收半启动实例，避免残留监听端口与后续状态错乱
    let server: OneBotWsServerInstance | null = null;
    try {
      server = createOneBotWsServer({
        port: options.port,
        ...(options.accessToken ? { accessToken: options.accessToken } : {}),
        onEvent: (frame) => {
          this.handleEvent(frame).catch((error) => {
            aiLogger.warn(`${LOG_PREFIX} 事件处理失败: ${String(error)}`);
          });
        },
        logger: (level, message) => {
          this.logToBuffer(level, message);
        },
      });
      this.wsServer = server;
      await server.start();
    } catch (error) {
      this.wsServer = null;
      await this.disposeApprovalBridge();
      if (server) {
        try {
          await server.stop();
        } catch {
          // info 清理失败不覆盖原始启动错误
        }
      }
      throw error;
    }
    aiLogger.info(`${LOG_PREFIX} OneBot 桥接已启动（端口 ${server.boundPort}）`);
  }

  // info 停止：关服务端
  async stop(): Promise<void> {
    if (this.wsServer) {
      await this.wsServer.stop();
      this.wsServer = null;
    }
    await this.disposeApprovalBridge();
    aiLogger.info(`${LOG_PREFIX} OneBot 桥接已停止`);
  }

  // info 入站已在 start 内桥接，此处固定返回 null
  async parseInbound(_raw: unknown): Promise<InboundMessage | null> {
    return null;
  }

  // info 出站切分委托入口：collectAndSend 优先调用，避免上游朴素预切分切断结构
  splitOutboundMessage(text: string): string[] {
    return splitOutboundText(text, this.capabilities.maxMessageLength);
  }

  // info 构建当前会话 agent 工具集，按配置开关与用户角色过滤
  buildAgentTools(config: ChannelConfig, message: InboundMessage): ToolSet | null {
    const onebotConfig = this.onebotConfig ?? parseOneBotConfig(config);
    const role = resolveOneBotRole(onebotConfig, message.externalUserId);
    const tools = createOneBotAgentToolSet(
      {
        config: onebotConfig,
        accountId: config.accountId,
        chatId: message.externalChatId,
        userId: message.externalUserId,
        sendAction: (action, params) =>
          this.requireServer().sendAction(action, params),
      },
      role,
    );
    // info 通用文件回发工具并入（转换产物回发场景）
    const fileTools = buildChannelFileReplyTools({
      adapter: this,
      externalChatId: message.externalChatId,
      replyToMessageId: message.externalMessageId,
    });
    return Object.keys({ ...tools, ...fileTools }).length > 0 ? { ...tools, ...fileTools } : null;
  }

  // info 出站：按 externalChatId 前缀路由群/私聊，超长分段串发
  async send(message: OutboundMessage): Promise<ChannelSendResult> {
    const server = this.requireServer();
    // info 安静时段策略：控制类消息（审批/命令/撤回）内部旁路；silent 直接丢弃，notice 改为单条提示
    const quiet =
      message.bypassQuietHours === true
        ? { active: false, text: '' }
        : this.resolveQuietHoursOutbound();
    if (quiet.active && !quiet.text) {
      this.logToBuffer('info', `安静时段已静默出站（chatId=${message.externalChatId}）`);
      return { externalMessageId: '', internalMessageId: '', sentAt: Date.now() };
    }
    // info 文件消息：upload_private/group_file 上传本地文件（绝对路径，OneBot 端自行读取）
    const filePayload = readFilePayload(message.content);
    if (filePayload) {
      const chatId = message.externalChatId;
      const isGroup = chatId.startsWith('group:');
      const filename = filePayload.filename ?? filePayload.absPath.slice(filePayload.absPath.lastIndexOf('\\') + 1).slice(filePayload.absPath.lastIndexOf('/') + 1);
      const data = (await server.sendAction(isGroup ? 'upload_group_file' : 'upload_private_file', isGroup
        ? { group_id: Number(chatId.slice('group:'.length)), file: filePayload.absPath, name: filename }
        : { user_id: Number(chatId.slice('private:'.length)), file: filePayload.absPath, name: filename })) as { message_id?: number } | null;
      this.logToBuffer('info', `文件已发送（chatId=${chatId}, file=${filename}）`);
      return {
        externalMessageId: String(data?.message_id ?? ''),
        internalMessageId: String(data?.message_id ?? ''),
        sentAt: Date.now(),
      };
    }
    const originalText = 'text' in message.content ? message.content.text : '';
    const text = quiet.active ? quiet.text : originalText;
    // info 已由收集器切分的分段再走一次切分保持幂等（短文本原样返回）
    const chunks = splitOutboundText(text, this.capabilities.maxMessageLength);
    if (chunks.length === 0) {
      // info 上游已挡空文本，此处兜底告警，不抛错
      aiLogger.warn(`${LOG_PREFIX} 出站文本为空，跳过发送（chatId=${message.externalChatId}）`);
      return { externalMessageId: '', internalMessageId: '', sentAt: Date.now() };
    }
    // info 末次发送结果（分段串发时仅回传最后一段的回执）
    let lastResult: ChannelSendResult = { externalMessageId: '', internalMessageId: '', sentAt: Date.now() };
    for (const chunk of chunks) {
      const chatId = message.externalChatId;
      const isGroup = chatId.startsWith('group:');
      const action = isGroup ? 'send_group_msg' : 'send_private_msg';
      const params = isGroup
        ? { group_id: Number(chatId.slice('group:'.length)), message: [{ type: 'text', data: { text: chunk } }] }
        : { user_id: Number(chatId.slice('private:'.length)), message: [{ type: 'text', data: { text: chunk } }] };
      const data = (await server.sendAction(action, params)) as { message_id?: number } | null;
      lastResult = {
        externalMessageId: String(data?.message_id ?? ''),
        internalMessageId: String(data?.message_id ?? ''),
        sentAt: Date.now(),
      };
    }
    // info 文本全部发送成功后再补语音回：安静时段替换提示或控制类消息不补语音
    if (!quiet.active && message.suppressVoice !== true) {
      await this.maybeSendVoiceReply(originalText, message.externalChatId);
    }
    return lastResult;
  }

  // info 语音回复：开关关闭或超长时由核心直接跳过，异常不外抛
  private async maybeSendVoiceReply(text: string, externalChatId: string): Promise<void> {
    if (!this.onebotConfig) {
      return;
    }
    await sendVoiceReply(
      { externalChatId, text },
      this.onebotConfig,
      {
        sendAction: (action, params) => this.requireServer().sendAction(action, params),
        outDir: path.join(app.getPath('userData'), 'channels', 'onebot-tts'),
        onWarn: (message) => this.logToBuffer('warn', `语音回复失败: ${message}`),
      },
    );
  }

  // info 不支持编辑已发消息
  async update(_internalMessageId: string, _content: OutboundContent): Promise<void> {
    aiLogger.warn(`${LOG_PREFIX} OneBot 桥接不支持消息编辑`);
  }

  // info 健康检查：协议端在线即健康
  async healthCheck(): Promise<ChannelHealth> {
    const connected = this.wsServer?.isClientConnected() ?? false;
    return {
      healthy: connected,
      detail: connected ? undefined : '协议端未连接',
      lastHeartbeatAt: Date.now(),
    };
  }

  // info 事件处理：决策链 → 桥接统一入站
  private async handleEvent(frame: OneBotEventFrame): Promise<void> {
    // info 通知事件交给防撤回处理；其余非消息事件静默跳过
    if (frame.post_type !== 'message') {
      if (frame.post_type === 'notice') {
        await this.handleNotice(frame);
      }
      if (frame.post_type === 'request') {
        await this.handleJoinRequest(frame);
      }
      return;
    }
    if (!isEventFrame(frame)) {
      return;
    }
    if (!this.onebotConfig || !this.config) {
      return;
    }
    // info 缺少 message_id 无法去重与回执，丢弃并留痕（不再产出 'undefined' 外部消息 id）
    if (typeof frame.message_id !== 'number' || !Number.isFinite(frame.message_id)) {
      this.logToBuffer('warn', '消息缺少 message_id，已丢弃');
      return;
    }
    // info 入站会话 id（群聊带 group: 前缀，私聊带 private: 前缀）
    const inboundChatId =
      frame.message_type === 'group' && typeof frame.group_id === 'number'
        ? `group:${frame.group_id}`
        : `private:${frame.user_id}`;
    // info 审批回复豁免：该会话存在待处理审批/提问时，未 @ 的 /approve 等指令放行
    const bypassMentionGate = this.shouldBypassMentionGate(frame, inboundChatId);
    // info selfAccountId 取帧内 self_id（缺省空串由别名兜底），避免 at 段误判
    const decision = decideInbound(frame, {
      allowUsers: this.onebotConfig.allowUsers,
      allowGroups: this.onebotConfig.allowGroups,
      replyOnlyWhenMentioned: this.onebotConfig.replyOnlyWhenMentioned,
      mentionAliases: this.onebotConfig.mentionAliases,
      selfAccountId: typeof frame.self_id === 'number' ? String(frame.self_id) : '',
      bypassMentionGate,
    });
    if (!decision.allowed) {
      this.logToBuffer('info', `消息已拦截: ${decision.reason}`);
      return;
    }
    // info 刷屏拦截：同用户同会话窗口内超限直接丢弃
    if (this.onebotConfig.spamGuardEnabled) {
      const verdict = this.ensureSpamGuard().check(String(frame.user_id), inboundChatId);
      if (verdict.blocked) {
        this.logToBuffer('warn', `刷屏拦截：${verdict.reason ?? '发送过于频繁'}`);
        return;
      }
    }
    // info 合并转发先远程取回并展开；失败降级为提示文本，绝不静默丢消息
    const forwardIds = extractForwardIds(frame.message);
    let forwardText: string | undefined;
    if (forwardIds.length > 0) {
      forwardText = await fetchForwardText(forwardIds, {
        sendAction: (action, params) => this.requireServer().sendAction(action, params),
        onError: (id, error) => {
          this.logToBuffer('warn', `合并转发读取失败（id=${id}）: ${String(error)}`);
        },
      });
    }
    // info 语音段：开关关闭给提示，开启则下载并本地转写；失败降级不阻塞消息
    const voiceText = await this.resolveInboundVoiceText(frame);
    const inbound = parseInboundToMessage(frame, {
      ...(forwardText !== undefined ? { forwardText } : {}),
      ...(voiceText !== undefined ? { voiceText } : {}),
      stripLeadingMentions: {
        selfId: typeof frame.self_id === 'number' ? String(frame.self_id) : '',
        aliases: this.onebotConfig.mentionAliases,
      },
    });
    if (!inbound) {
      return;
    }
    // info 审批/提问回复优先拦截，命中后不再进入统一入站与模型轮次
    if (await this.maybeHandleApprovalReply(inbound)) {
      return;
    }
    // info 群管命令优先拦截，命中后不再进入统一入站与模型轮次
    if (await this.maybeHandleGroupAdminCommand(inbound)) {
      return;
    }
    // info /找 命令优先拦截，命中后不再进入统一入站与模型轮次
    if (await this.maybeHandleHistoryFind(inbound)) {
      return;
    }
    // info 提醒命令快速拦截，命中后不再进入统一站点模型执行
    if (
      await maybeHandleReminderCommand(inbound, this.onebotConfig, {
        reply: (chatId, text) => this.replyText(chatId, text),
      })
    ) {
      return;
    }
    // info 运营玩法命令快速拦截，命中后不再进入统一站点模型执行
    const role = resolveOneBotRole(this.onebotConfig, String(frame.user_id));
    const activeConfig = this.onebotConfig;
    if (
      await maybeHandleOperationsCommand(inbound, activeConfig, {
        accountId: this.config.accountId,
        reply: (chatId, text) => this.replyText(chatId, text),
        isAdmin: role === 'owner' || role === 'admin',
        broadcast: async (text) => {
          const targets = new Set([
            ...activeConfig.allowGroups.map((id) => `group:${id}`),
            ...activeConfig.allowUsers.map((id) => `private:${id}`),
          ]);
          for (const chatId of targets) {
            await this.send({
              channelType: 'onebot',
              externalChatId: chatId,
              content: { type: 'text', text },
              isStreaming: false,
              bypassQuietHours: true,
              suppressVoice: true,
            });
          }
        },
      })
    ) {
      return;
    }
    // info 敏感词命中先替换为 ***，再进入统一入站与模型轮次
    let governedInbound = this.applySensitiveWords(inbound);
    // info 省 token：低价值群消息只入缓冲，命中唤醒条件时带上下文触发本轮
    if (this.onebotConfig.tokenSavingEnabled) {
      const messageSegments = Array.isArray(frame.message) ? frame.message : [];
      const mentioned = isMentionedInText(frame, {
        allowUsers: this.onebotConfig.allowUsers,
        allowGroups: this.onebotConfig.allowGroups,
        replyOnlyWhenMentioned: this.onebotConfig.replyOnlyWhenMentioned,
        mentionAliases: this.onebotConfig.mentionAliases,
        selfAccountId:
          typeof frame.self_id === 'number' ? String(frame.self_id) : '',
      });
      const isReply = messageSegments.some((segment) => segment?.type === 'reply');
      const decision = decideOneBotWake({
        text: this.inboundText(governedInbound),
        isGroup: frame.message_type === 'group',
        mentioned,
        isReply,
        threshold:
          this.onebotConfig.tokenSavingThreshold ??
          DEFAULT_TOKEN_SAVING_THRESHOLD,
      });
      if (!decision.wake) {
        this.wakeBuffer.push(inboundChatId, {
          userId: String(frame.user_id),
          senderName: inbound.senderName ?? String(frame.user_id),
          text: this.inboundText(governedInbound),
          receivedAt: Date.now(),
        });
        this.logToBuffer(
          'info',
          `省 token 缓冲消息：chatId=${inboundChatId}，score=${decision.score}`,
        );
        await this.archiveInbound(governedInbound);
        return;
      }
      const buffered = this.wakeBuffer.take(inboundChatId);
      if (buffered.length > 0) {
        governedInbound = {
          ...governedInbound,
          parts: [
            {
              type: 'text',
              text: withBufferedContext(
                this.inboundText(governedInbound),
                buffered,
              ),
            },
            ...governedInbound.parts.filter((part) => part.type !== 'text'),
          ],
        };
      }
    }
    await ingestAdapterMessage(this, governedInbound, this.config.accountId);
    // info 投递成功后写归档，失败仅告警不阻断消息处理
    await this.archiveInbound(governedInbound);
  }

  // info 处理通知事件：群撤回按归档原文回显
  // info 入群/加好友请求自动审批
  private async handleJoinRequest(frame: OneBotEventFrame): Promise<void> {
    if (!this.onebotConfig) {
      return;
    }
    const decision = decideJoinApproval(frame, this.onebotConfig);
    if (decision.action === 'ignore') {
      return;
    }
    try {
      if (decision.action === 'approve-group') {
        await this.requireServer().sendAction('set_group_add_request', {
          flag: decision.flag,
          sub_type: decision.subType,
          approve: true,
        });
      } else {
        await this.requireServer().sendAction('set_friend_add_request', {
          flag: decision.flag,
          approve: true,
        });
      }
    } catch (error) {
      this.logToBuffer(
        'warn',
        `自动审批失败: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  private async handleNotice(frame: OneBotEventFrame): Promise<void> {
    if (frame.notice_type !== 'group_recall' || !this.onebotConfig || !this.config) {
      return;
    }
    if (!this.onebotConfig.antiRecallEnabled) {
      return;
    }
    if (this.onebotConfig.historyArchiveEnabled !== true) {
      this.logToBuffer('info', '群撤回事件：历史归档未开启，无法回显原文');
      return;
    }
    if (typeof frame.group_id !== 'number' || typeof frame.message_id !== 'number') {
      return;
    }
    const chatId = `group:${frame.group_id}`;
    let entry: OneBotHistoryEntry | null = null;
    try {
      entry = await findByMessageId({
        accountId: this.config.accountId,
        messageId: String(frame.message_id),
        chatId,
        // info 与归档保留期一致，避免撤回回显只看 7 天
        days: ONEBOT_HISTORY_RETENTION_DAYS,
      });
    } catch (error) {
      this.logToBuffer('warn', `撤回原文查询失败: ${String(error)}`);
      return;
    }
    if (!entry) {
      this.logToBuffer('info', `群 ${frame.group_id} 撤回事件无归档原文（message_id=${frame.message_id}）`);
      return;
    }
    try {
      await this.replyText(chatId, formatRecallEcho(entry));
    } catch (error) {
      this.logToBuffer('warn', `撤回回显发送失败: ${String(error)}`);
    }
  }

  // info 按需创建刷屏守卫
  private ensureSpamGuard(): SpamGuard {
    if (!this.spamGuard) {
      this.spamGuard = createSpamGuard({
        maxMessages: this.onebotConfig?.spamGuardMaxMessages ?? ONEBOT_DEFAULT_SPAM_MAX_MESSAGES,
        windowMs: this.onebotConfig?.spamGuardWindowMs ?? ONEBOT_DEFAULT_SPAM_WINDOW_MS,
        now: this.clock,
      });
    }
    return this.spamGuard;
  }

  // info 入站敏感词替换（仅文本段）
  private applySensitiveWords(inbound: InboundMessage): InboundMessage {
    const words = this.onebotConfig?.sensitiveWords ?? [];
    if (words.length === 0) {
      return inbound;
    }
    let hit = false;
    const parts = inbound.parts.map((part) => {
      if (part.type !== 'text') {
        return part;
      }
      const masked = maskSensitiveWords(part.text, words);
      hit = hit || masked.hit;
      return { type: 'text' as const, text: masked.text };
    });
    if (hit) {
      this.logToBuffer('info', '入站消息命中敏感词，已脱敏');
    }
    return { ...inbound, parts };
  }

  // info 当前是否处于安静时段及对应出站策略（silent 时 text 为空）
  private resolveQuietHoursOutbound(): { active: boolean; text: string } {
    if (!this.onebotConfig?.quietHoursEnabled) {
      return { active: false, text: '' };
    }
    if (!isQuietHours(this.clock(), this.onebotConfig.quietHoursRange)) {
      return { active: false, text: '' };
    }
    return {
      active: true,
      text: this.onebotConfig.quietHoursMode === 'silent' ? '' : ONEBOT_QUIET_NOTICE_TEXT,
    };
  }

  // info 启动清理过期归档（仅归档开启时执行，失败不阻断启动）
  private async pruneHistoryOnStart(accountId: string): Promise<void> {
    if (this.onebotConfig?.historyArchiveEnabled !== true) {
      return;
    }
    try {
      await pruneExpired(accountId, Date.now());
    } catch (error) {
      this.logToBuffer('warn', `历史归档清理失败: ${String(error)}`);
    }
  }

  // info 拼接入站消息文本
  private inboundText(inbound: InboundMessage): string {
    return inbound.parts
      .filter((part): part is { type: 'text'; text: string } => part.type === 'text')
      .map((part) => part.text)
      .join('\n');
  }

  // info 审批/提问卡片转发入口：未启用返回 false 交回上游自动拒绝
  async relayApprovalInteraction(request: ChannelInteractionRelayRequest): Promise<boolean> {
    if (this.onebotConfig?.approvalRelayEnabled !== true || !this.approvalBridge) {
      return false;
    }
    await this.approvalBridge.register(request);
    return true;
  }

  // info 按配置创建审批桥（默认关闭）
  private createApprovalBridgeForConfig(): ApprovalBridge | null {
    if (this.onebotConfig?.approvalRelayEnabled !== true) {
      return null;
    }
    const yunaWinId = this.channelWindowId;
    return createApprovalBridge({
      sendCard: async (chatId, text) => {
        await this.replyText(chatId, text);
      },
      respond: async (action, args) => {
        const { runChatRpcAction } = await import('../../ideAsync/chatRpc');
        return runChatRpcAction(action, args, yunaWinId);
      },
      now: this.clock,
    });
  }

  // info 清理审批桥计时器并对待处理项回填拒绝
  private async disposeApprovalBridge(): Promise<void> {
    const bridge = this.approvalBridge;
    this.approvalBridge = null;
    if (bridge) {
      await bridge.dispose();
    }
  }

  // info 判断是否豁免群聊 @ 门禁：仅审批回复指令且该会话存在待处理交互时成立
  private shouldBypassMentionGate(frame: OneBotEventFrame, chatId: string): boolean {
    if (frame.message_type !== 'group') {
      return false;
    }
    if (this.onebotConfig?.replyOnlyWhenMentioned === false) {
      return false;
    }
    const text = extractPlainText(frame);
    // info 群管命令属于显式指令，未 @ 也应放行
    if (
      this.onebotConfig?.groupAdminEnabled === true &&
      parseGroupAdminCommand(text) !== null
    ) {
      return true;
    }
    if (this.onebotConfig?.approvalRelayEnabled !== true || !this.approvalBridge) {
      return false;
    }
    if (parseCommand(text) === null) {
      return false;
    }
    return this.approvalBridge.hasPending(chatId);
  }

  // info 群管命令：命中后执行 OneBot action 并回复结果
  private async maybeHandleGroupAdminCommand(inbound: InboundMessage): Promise<boolean> {
    if (!this.onebotConfig || !this.config) {
      return false;
    }
    const chatId = inbound.externalChatId;
    if (!chatId.startsWith('group:')) {
      return false;
    }
    const groupId = Number.parseInt(chatId.slice('group:'.length), 10);
    if (!Number.isFinite(groupId)) {
      return false;
    }
    return maybeHandleGroupAdminCommand({
      text: this.inboundText(inbound),
      chatId,
      groupId,
      userId: inbound.externalUserId,
      role: resolveOneBotRole(this.onebotConfig, inbound.externalUserId),
      config: this.onebotConfig,
      deps: {
        sendAction: (action, params) => this.requireServer().sendAction(action, params),
        reply: (id, text) => this.replyText(id, text),
        now: () => this.clock(),
      },
    });
  }

  // info 入站先解析审批/提问回复，命中则回复确认并停止分发
  private async maybeHandleApprovalReply(inbound: InboundMessage): Promise<boolean> {
    if (this.onebotConfig?.approvalRelayEnabled !== true || !this.approvalBridge) {
      return false;
    }
    const role = resolveRoles({
      senderUserId: inbound.externalUserId,
      ownerIds: this.onebotConfig.ownerIds,
      adminIds: this.onebotConfig.adminIds,
    });
    const result = await this.approvalBridge.resolveReply(
      inbound.externalChatId,
      inbound.externalUserId,
      this.inboundText(inbound),
      role,
    );
    if (!result.handled) {
      return false;
    }
    if (result.reply) {
      try {
        await this.replyText(inbound.externalChatId, result.reply);
      } catch (error) {
        this.logToBuffer('warn', `审批回复确认发送失败: ${String(error)}`);
      }
    }
    return true;
  }

  // info 处理 /找 命令：返回 true 表示已拦截并回复
  private async maybeHandleHistoryFind(inbound: InboundMessage): Promise<boolean> {
    const keyword = parseHistoryFindKeyword(this.inboundText(inbound));
    if (!keyword) {
      return false;
    }
    const enabled = this.onebotConfig?.historySearchEnabled === true;
    try {
      if (!enabled) {
        await this.replyText(inbound.externalChatId, HISTORY_SEARCH_DISABLED_TEXT);
        return true;
      }
      const hits = await searchHistory({
        accountId: this.config?.accountId ?? '',
        chatId: inbound.externalChatId,
        keyword,
        days: HISTORY_SEARCH_DAYS,
        limit: HISTORY_SEARCH_REPLY_LIMIT,
      });
      await this.replyText(
        inbound.externalChatId,
        formatHistorySearchReply({ enabled, hits }),
      );
      return true;
    } catch (error) {
      this.logToBuffer('warn', `历史检索失败: ${String(error)}`);
      return false;
    }
  }

  // info 写入入站归档（消息文本中的 QQ 号脱敏）
  private async archiveInbound(inbound: InboundMessage): Promise<void> {
    if (this.onebotConfig?.historyArchiveEnabled !== true || !this.config) {
      return;
    }
    const text = this.inboundText(inbound);
    if (!text.trim()) {
      return;
    }
    try {
      await appendHistoryEntry({
        accountId: this.config.accountId,
        entry: {
          ts: inbound.receivedAt,
          chatId: inbound.externalChatId,
          userId: inbound.externalUserId,
          senderName: inbound.senderName ?? '',
          messageId: inbound.externalMessageId,
          text: text.replace(/\d{5,}/g, (match) => maskQqId(match)),
        },
      });
    } catch (error) {
      this.logToBuffer('warn', `历史归档写入失败: ${String(error)}`);
    }
  }

  // info 发送控制类文本回复（旁路安静时段且不合成语音）
  private async replyText(externalChatId: string, text: string): Promise<void> {
    await this.send({
      channelType: this.channelType,
      externalChatId,
      content: { type: 'text', text },
      isStreaming: false,
      bypassQuietHours: true,
      suppressVoice: true,
    });
  }

  // info 语音入站文本：无 record 段返回 undefined，关闭返回提示，开启逐条转写
  private async resolveInboundVoiceText(frame: OneBotEventFrame): Promise<string | undefined> {
    const segments = extractVoiceSegments(frame);
    if (segments.length === 0) {
      return undefined;
    }
    if (this.onebotConfig?.voiceInputEnabled !== true) {
      return VOICE_DISABLED_HINT;
    }
    // info 未显式配置档位时跟随全局当前档位，避免用户选择 tiny/small 后恒未就绪
    const tier = resolveOneBotSttTier(
      this.onebotConfig,
      localSttDownloadService.currentTier(),
    );
    return transcribeVoiceSegments(segments, {
      resolveAudio: (segment) =>
        resolveVoiceAudio(segment, {
          sendAction: (action, params) => this.requireServer().sendAction(action, params),
          tempDir: CACHE_PATH,
        }),
      transcribe: (audioPath) => transcribeWithLocalStt(audioPath, { tier }),
      onError: (error) => this.logToBuffer('warn', `语音转写失败: ${String(error)}`),
    });
  }

  // info 写渠道日志缓冲（面板日志弹窗可见），QQ 号脱敏
  private logToBuffer(level: 'info' | 'warn' | 'error', message: string): void {
    aiLogger[level](`${LOG_PREFIX} ${message}`);
    if (!this.config) {
      return;
    }
    channelLogBuffer.append(`${this.config.channelType}:${this.config.accountId}`, {
      timestamp: Date.now(),
      level,
      message: message.replace(/\d{5,}/g, (match) => maskQqId(match)),
      channelId: `${this.config.channelType}:${this.config.accountId}`,
    });
  }

  // info 获取运行中的服务端（未启动抛错）
  private requireServer(): OneBotWsServerInstance {
    if (!this.wsServer) {
      throw new Error('OneBot 桥接未启动');
    }
    return this.wsServer;
  }
}

export { parseInboundToMessage, parseOneBotConfig };

