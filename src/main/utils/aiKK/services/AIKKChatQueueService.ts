import { ConfigService } from '../../nodeServer/server/ai/aiKK/services/configService';
import VoiceService from '../../nodeServer/server/ai/aiKK/services/voiceService';
import type { AIKKChatQueueSnapshot, AIKKChatSendRequest, AIKKChatSendResult } from '../types/chat';

/** 特殊 emoji 清理正则 */
// eslint-disable-next-line no-misleading-character-class
const AIKK_SPECIAL_EMOJI_REGEX = /[✨❤️💕🎀🔍📚📊💬🎯✅❌⚠️💡🌟🚀📝🎉🤖👀📋🔧💝🌸⚡🎨🎓💼🧠♡♥❤💕💖💗💙💚💛💜🧡]/gu;
import { AIKKRuntimeStore } from '../stores/aikkRuntimeStore';
import { AIKKOpenClawChatService } from './AIKKOpenClawChatService';
import { AIKKEventBroadcastService } from './AIKKEventBroadcastService';
import { isAIKKEventOrderError, normalizeAIKKChatError } from '../utils/gatewayError';

interface AIKKQueueTask {
  /** 聊天请求 */
  request: AIKKChatSendRequest;
  /** 成功回调 */
  resolve: (result: AIKKChatSendResult) => void;
  /** 失败回调 */
  reject: (error: Error) => void;
}

export class AIKKChatQueueService {
  /** 单例实例 */
  private static instance: AIKKChatQueueService;
  /** 等待队列 */
  private queue: AIKKQueueTask[] = [];
  /** 是否正在运行 */
  private running = false;
  /** 当前请求 ID */
  private activeRequestId: string | null = null;
  /** 运行态 Store */
  private readonly runtimeStore = AIKKRuntimeStore.getInstance();
  /** 通信服务 */
  private readonly chatService = AIKKOpenClawChatService.getInstance();
  /** 广播服务 */
  private readonly broadcastService = AIKKEventBroadcastService.getInstance();

  private constructor() {}

  /** 获取单例实例 */
  static getInstance(): AIKKChatQueueService {
    if (!AIKKChatQueueService.instance) {
      AIKKChatQueueService.instance = new AIKKChatQueueService();
    }
    return AIKKChatQueueService.instance;
  }

  /** 消息入队 */
  enqueue(request: AIKKChatSendRequest): Promise<AIKKChatSendResult> {
    return new Promise((resolve, reject) => {
      this.queue.push({ request, resolve, reject });
      this.syncQueueSnapshot(null, null);
      this.broadcastService.broadcast('aikk-status-change', {
        status: 'pending',
        description: '消息已进入 KK 队列',
      });
      void this.runNext();
    });
  }

  /** 消息入队后立即返回 */
  enqueueDetached(request: AIKKChatSendRequest): AIKKChatQueueSnapshot {
    this.queue.push({
      request,
      resolve: () => undefined,
      reject: () => undefined,
    });
    const snapshot = this.syncQueueSnapshot(null, null);
    this.broadcastService.broadcast('aikk-status-change', {
      status: 'pending',
      description: '消息已进入 KK 队列',
    });
    void this.runNext();
    return snapshot;
  }

  /** 获取队列状态 */
  getSnapshot(): AIKKChatQueueSnapshot {
    return this.runtimeStore.getQueueSnapshot();
  }

  /** 执行下一条消息 */
  private async runNext(): Promise<void> {
    if (this.running) {
      return;
    }

    const task = this.queue.shift();
    if (!task) {
      this.syncQueueSnapshot(null, null);
      return;
    }

    this.running = true;
    this.activeRequestId = task.request.requestId ?? null;
    this.syncQueueSnapshot(null, null);
    this.broadcastThinking(task.request.message);

    try {
      const result = await this.executeWithEventOrderRetry(task.request);
      this.handleSuccess(result, task.request.message);
      task.resolve(result);
    } catch (error) {
      const chatError = normalizeAIKKChatError(error);
      this.handleError(chatError.message);
      task.reject(chatError);
    } finally {
      this.running = false;
      this.activeRequestId = null;
      this.syncQueueSnapshot(null, null);
      void this.runNext();
    }
  }

  /** 执行并处理事件顺序异常重试 */
  private async executeWithEventOrderRetry(
    request: AIKKChatSendRequest,
  ): Promise<AIKKChatSendResult> {
    try {
      return await this.chatService.sendMessage(request);
    } catch (error) {
      if (!isAIKKEventOrderError(error)) {
        throw error;
      }
      return this.chatService.sendMessage(request);
    }
  }

  /** 广播思考状态 */
  private broadcastThinking(message: string): void {
    this.broadcastService.broadcast('aikk-message', {
      type: 'user-message',
      payload: {
        content: message,
        sender: ConfigService.getInstance().getConfig().userName || '主人',
      },
    });
    this.broadcastService.broadcast('aikk-status-change', {
      status: 'thinking',
      description: 'KK 正在思考',
    });
  }

  /** 归一化回复内容用于去重 */
  private normalizeReplyForDedup(reply: string): string {
    return reply
      .replace(/<#[\d.]+#>/g, '')
      .replace(/[\u{1F300}-\u{1F9FF}]/gu, '')
      .replace(/[\u{2600}-\u{27BF}]/gu, '')
      .replace(/[\u{1F000}-\u{1F02F}]/gu, '')
      .replace(/[\u{1F0A0}-\u{1F0FF}]/gu, '')
      .replace(AIKK_SPECIAL_EMOJI_REGEX, '')
      .replace(/\*\*([^*]+)\*\*/g, '$1')
      .replace(/\*([^*]+)\*/g, '$1')
      .replace(/`([^`]+)`/g, '$1')
      .replace(/^#{1,6}\s+/gm, '')
      .replace(/^[-*+]\s+/gm, '')
      .replace(/^\d+\.\s+/gm, '')
      .replace(/\[([^\]]+)]\([^)]+\)/g, '$1')
      .replace(/https?:\/\/[^\s]+/g, '')
      .replace(/\n{2,}/g, '。')
      .replace(/\n/g, '，')
      .replace(/\s{2,}/g, ' ')
      .trim();
  }

  /** 判断回复是否刚通过通知桥推送 */
  private wasRecentlyNotified(reply: string, now: number): boolean {
    const normalizedReply = this.normalizeReplyForDedup(reply);
    return this.runtimeStore.getRecentEvents(10).some((event) => (
      event.type === 'notify' &&
      this.normalizeReplyForDedup(event.message) === normalizedReply &&
      now - event.time < 10000
    ));
  }

  /** 处理成功结果 */
  private handleSuccess(result: AIKKChatSendResult, message: string): void {
    const now = Date.now();
    const config = ConfigService.getInstance().getConfig();
    const notified = this.wasRecentlyNotified(result.reply, now);
    this.runtimeStore.addEvent({
      type: 'chat',
      level: 'success',
      time: now,
      message,
    });
    this.syncQueueSnapshot(now, null);
    if (!notified) {
      void VoiceService.getInstance().speak(result.reply, {
        emotion: result.emotion,
        priority: 'normal',
      });
      this.broadcastService.broadcast('aikk-message', {
        type: 'agent-response',
        payload: {
          content: result.reply,
          emotion: result.emotion,
          requestId: result.requestId,
          sender: config.petName || result.agentName || 'KK',
        },
      });
    }
    this.broadcastService.broadcast('aikk-mood-change', {
      mood: result.mood,
      duration: result.moodDuration,
    });
    this.broadcastService.broadcast('aikk-status-change', {
      status: 'success',
      description: 'KK 回复完成',
    });
  }

  /** 处理失败结果 */
  private handleError(errorMessage: string): void {
    const now = Date.now();
    this.runtimeStore.addEvent({
      type: 'chat',
      level: 'error',
      time: now,
      message: errorMessage,
    });
    this.syncQueueSnapshot(null, { time: now, message: errorMessage });
    this.broadcastService.broadcast('aikk-status-change', {
      status: 'error',
      description: errorMessage,
    });
  }

  /** 同步队列状态 */
  private syncQueueSnapshot(
    lastSuccessAt: number | null,
    lastError: { time: number; message: string } | null,
  ): AIKKChatQueueSnapshot {
    const currentSnapshot = this.runtimeStore.getQueueSnapshot();
    const nextSnapshot: AIKKChatQueueSnapshot = {
      running: this.running,
      pendingCount: this.queue.length,
      activeRequestId: this.activeRequestId,
      lastSuccessAt: lastSuccessAt ?? currentSnapshot.lastSuccessAt,
      lastErrorAt: lastError?.time ?? currentSnapshot.lastErrorAt,
      lastError: lastError?.message ?? currentSnapshot.lastError,
    };
    return this.runtimeStore.setQueueSnapshot(nextSnapshot);
  }
}
