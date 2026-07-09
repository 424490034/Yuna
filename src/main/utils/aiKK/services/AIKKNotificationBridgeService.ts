import VoiceService from '../../nodeServer/server/ai/aiKK/services/voiceService';
import type {
  AIKKNotifyReceiveRequest,
  AIKKNotifyReceiveResult,
} from '../types/notification';
import type { AIKKNotifyStatusResponse } from '../stores/aikkRuntimeStore';
import { AIKKRuntimeStore } from '../stores/aikkRuntimeStore';
import { AIKKEventBroadcastService } from './AIKKEventBroadcastService';

export class AIKKNotificationBridgeService {
  /** 单例实例 */
  private static instance: AIKKNotificationBridgeService;
  /** 运行态存储 */
  private readonly runtimeStore = AIKKRuntimeStore.getInstance();
  /** 广播服务 */
  private readonly broadcastService = AIKKEventBroadcastService.getInstance();

  private constructor() {}

  /** 获取单例实例 */
  static getInstance(): AIKKNotificationBridgeService {
    if (!AIKKNotificationBridgeService.instance) {
      AIKKNotificationBridgeService.instance = new AIKKNotificationBridgeService();
    }
    return AIKKNotificationBridgeService.instance;
  }

  /** 接收通知 */
  receive(request: AIKKNotifyReceiveRequest): AIKKNotifyReceiveResult {
    const receivedAt = Date.now();
    const requestId = request.requestId ?? `notify-${receivedAt}`;
    this.runtimeStore.setNotificationSnapshot({
      lastMessageType: request.type,
      lastMessageTime: receivedAt,
      lastError: null,
    });
    this.runtimeStore.addEvent({
      type: 'notify',
      level: 'info',
      time: receivedAt,
      message: request.payload.content ?? request.type,
    });
    this.broadcastNotification(request);
    return {
      accepted: true,
      requestId,
      type: request.type,
      receivedAt,
    };
  }

  /** 获取通知桥状态 */
  getStatus(): AIKKNotifyStatusResponse {
    const snapshot = this.runtimeStore.getNotificationSnapshot();
    return {
      lastMessageType: snapshot.lastMessageType,
      lastMessageTime: snapshot.lastMessageTime,
      error: snapshot.lastError,
    };
  }

  /** 触发语音播报 */
  private speakAgentResponse(request: AIKKNotifyReceiveRequest): void {
    if (request.type !== 'agent-response' || !request.payload.content) {
      return;
    }
    void VoiceService.getInstance().speak(request.payload.content, {
      emotion: request.payload.emotion,
      priority: 'normal',
    });
  }

  /** 广播通知 */
  private broadcastNotification(request: AIKKNotifyReceiveRequest): void {
    if (request.type === 'status-update') {
      this.broadcastService.broadcast('aikk-status-change', {
        status: request.payload.content ?? 'status-update',
      });
      return;
    }

    if (request.type === 'open-model-settings') {
      this.broadcastService.broadcast('aikk-desktop-command', {
        command: 'open-model-settings',
      });
      return;
    }

    this.speakAgentResponse(request);
    this.broadcastService.broadcast('aikk-message', {
      type: request.type,
      payload: request.payload,
    });
  }
}
