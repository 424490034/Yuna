import { randomUUID } from 'node:crypto';
import { getGatewayManager } from '../../nodeServer/server/openclaw/instance';
import { ConfigService } from '../../nodeServer/server/ai/aiKK/services/configService';
import { ChatService } from '../../nodeServer/server/ai/aiKK/services/chatService';
import { OpenClawControlModel } from '../../nodeServer/store/ai/openclawControl';
import { EmotionDetector } from '../../nodeServer/server/ai/aiKK/services/emotionDetector';
import type { PetStatus } from '../../nodeServer/server/ai/aiKK/services/chatService';
import type { AIKKChatSendRequest, AIKKChatSendResult } from '../types/chat';
import { extractAIKKMessage } from '../utils/messageExtractor';
import { AIKKChatError, normalizeAIKKChatError } from '../utils/gatewayError';
import { resolveAIKKAgent } from '../utils/agentResolver';
import { emotionToAIKKMood, getAIKKMoodDuration } from '../utils/mood';

const MAX_CHAT_MESSAGE_LENGTH = 8000;

const CHAT_REPLY_TIMEOUT_MS = 120000;

const CHAT_REPLY_POLL_INTERVAL_MS = 800;

const CHAT_SEND_ACK_TIMEOUT_MS = 15000;

const CHAT_TRANSCRIPT_TIMEOUT_MS = 5000;

const CHAT_HISTORY_LIMIT = 200;

const CHAT_HISTORY_MAX_CHARS = 1000000;

interface AIKKHistoryMessage {
  /** 消息角色 */
  role?: string;
  /** 消息内容 */
  content?: unknown;
  /** 消息时间 */
  timestamp?: string | number;
  /** 消息 ID */
  id?: string;
}

export class AIKKOpenClawChatService {
  /** 单例实例 */
  private static instance: AIKKOpenClawChatService;

  private constructor() {}

  /** 获取单例实例 */
  static getInstance(): AIKKOpenClawChatService {
    if (!AIKKOpenClawChatService.instance) {
      AIKKOpenClawChatService.instance = new AIKKOpenClawChatService();
    }
    return AIKKOpenClawChatService.instance;
  }

  /** 获取聊天历史 */
  async getHistory(agentId?: string): ReturnType<ChatService['getHistory']> {
    return ChatService.getInstance().getHistory(agentId);
  }

  /** 重置聊天会话 */
  async resetSession(agentId?: string): ReturnType<ChatService['resetSession']> {
    return ChatService.getInstance().resetSession(agentId);
  }

  /** 获取精灵球状态 */
  async getPetStatus(): Promise<PetStatus> {
    return ChatService.getInstance().getPetStatus();
  }

  /** 提取会话历史消息列表 */
  private extractHistoryMessages(history: unknown): AIKKHistoryMessage[] {
    if (Array.isArray(history)) {
      return history as AIKKHistoryMessage[];
    }
    if (!history || typeof history !== 'object') {
      return [];
    }
    const obj = history as Record<string, unknown>;
    const candidates = [obj.messages, obj.data, obj.result, obj.session];
    for (const candidate of candidates) {
      if (Array.isArray(candidate)) {
        return candidate as AIKKHistoryMessage[];
      }
      if (candidate && typeof candidate === 'object') {
        const messages = (candidate as Record<string, unknown>).messages;
        if (Array.isArray(messages)) {
          return messages as AIKKHistoryMessage[];
        }
      }
    }
    return [];
  }

  /** 读取 Gateway 历史消息 */
  private async loadGatewayHistory(sessionKey: string): Promise<AIKKHistoryMessage[]> {
    const history = await getGatewayManager().rpc('chat.history', {
      sessionKey,
      limit: CHAT_HISTORY_LIMIT,
      maxChars: CHAT_HISTORY_MAX_CHARS,
    });
    return this.extractHistoryMessages(history);
  }

  /** 读取 transcript 兜底历史消息 */
  private async loadTranscriptHistory(sessionKey: string): Promise<AIKKHistoryMessage[]> {
    const status = getGatewayManager().getStatus();
    if (status.state !== 'running') {
      return [];
    }
    const token = await OpenClawControlModel.getSetting('gatewayToken');
    const params = new URLSearchParams({
      sessionKey,
      limit: String(CHAT_HISTORY_LIMIT),
    });
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), CHAT_TRANSCRIPT_TIMEOUT_MS);
    try {
      const response = await fetch(`http://127.0.0.1:${status.port}/api/sessions/transcript?${params.toString()}`, {
        headers,
        signal: controller.signal,
      });
      if (!response.ok) {
        return [];
      }
      return this.extractHistoryMessages(await response.json());
    } catch {
      return [];
    } finally {
      clearTimeout(timeout);
    }
  }

  /** 读取可用于精灵球展示的历史消息 */
  private async loadDisplayHistory(sessionKey: string): Promise<AIKKHistoryMessage[]> {
    const gatewayMessages = await this.loadGatewayHistory(sessionKey);
    if (this.getLatestAssistantMessage(gatewayMessages)) {
      return gatewayMessages;
    }
    const transcriptMessages = await this.loadTranscriptHistory(sessionKey);
    return transcriptMessages.length > 0 ? transcriptMessages : gatewayMessages;
  }

  /** 获取最新助手消息 */
  private getLatestAssistantMessage(messages: AIKKHistoryMessage[]): AIKKHistoryMessage | null {
    for (let index = messages.length - 1; index >= 0; index -= 1) {
      const message = messages[index];
      if (message.role === 'assistant' && extractAIKKMessage(message).reply) {
        return message;
      }
    }
    return null;
  }

  /** 获取消息唯一标识 */
  private getMessageFingerprint(message: AIKKHistoryMessage | null): string | null {
    if (!message) {
      return null;
    }
    return [
      message.id ?? '',
      message.timestamp ?? '',
      extractAIKKMessage(message).reply,
    ].join('|');
  }

  /** 等待 Gateway 生成最终回复 */
  private async waitForAssistantReply(
    sessionKey: string,
    previousFingerprint: string | null,
    deadline: number,
  ): Promise<unknown> {
    while (Date.now() < deadline) {
      const latestMessage = this.getLatestAssistantMessage(await this.loadDisplayHistory(sessionKey));
      const latestFingerprint = this.getMessageFingerprint(latestMessage);
      if (latestMessage && latestFingerprint && latestFingerprint !== previousFingerprint) {
        return latestMessage;
      }
      await new Promise((resolve) => setTimeout(resolve, CHAT_REPLY_POLL_INTERVAL_MS));
    }
    throw new AIKKChatError('AIKK_RPC_ERROR', '等待 KK 回复超时');
  }

  /** 发送聊天消息 */
  async sendMessage(request: AIKKChatSendRequest): Promise<AIKKChatSendResult> {
    const startedAt = Date.now();
    const message = request.message.trim();
    const requestId = request.requestId ?? randomUUID();

    if (!message) {
      throw new AIKKChatError('AIKK_MESSAGE_INVALID', '测试消息不能为空');
    }
    if (message.length > MAX_CHAT_MESSAGE_LENGTH) {
      throw new AIKKChatError('AIKK_MESSAGE_INVALID', '消息长度不能超过 8000 字符');
    }

    try {
      const deadline = Date.now() + CHAT_REPLY_TIMEOUT_MS;
      const manager = getGatewayManager();
      if (!manager.isConnected()) {
        throw new AIKKChatError('AIKK_GATEWAY_DISCONNECTED', 'Gateway 未连接');
      }

      const resolvedAgent = await resolveAIKKAgent(request.agentId);
      const previousMessage = this.getLatestAssistantMessage(
        await this.loadDisplayHistory(resolvedAgent.sessionKey),
      );
      const previousFingerprint = this.getMessageFingerprint(previousMessage);
      try {
        await manager.rpc('chat.send', {
          sessionKey: resolvedAgent.sessionKey,
          message,
          deliver: false,
          idempotencyKey: requestId,
        }, CHAT_SEND_ACK_TIMEOUT_MS);
      } catch (error) {
        const errorMessage = error instanceof Error ? error.message : String(error);
        if (!/timeout/i.test(errorMessage)) {
          throw error;
        }
      }
      const result = await this.waitForAssistantReply(
        resolvedAgent.sessionKey,
        previousFingerprint,
        deadline,
      );
      const extractedMessage = extractAIKKMessage(result);
      const reply = extractedMessage.reply;
      const emotion = extractedMessage.emotion ?? EmotionDetector.detect(reply);
      const config = ConfigService.getInstance().getConfig();

      return {
        result,
        reply,
        emotion,
        mood: emotionToAIKKMood(emotion),
        moodDuration: getAIKKMoodDuration(emotion),
        agentId: resolvedAgent.effectiveAgentId,
        agentName: resolvedAgent.agent.name || config.petName || 'KK',
        sessionKey: resolvedAgent.sessionKey,
        requestId,
        elapsedMs: Date.now() - startedAt,
      };
    } catch (error) {
      throw normalizeAIKKChatError(error);
    }
  }
}
