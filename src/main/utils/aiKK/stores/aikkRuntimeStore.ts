import type { AIKKChatQueueSnapshot } from '../types/chat';
import type { AIKKNotifyType } from '../types/notification';

export type AIKKRuntimeEventType =
  | 'gateway'
  | 'agent'
  | 'chat'
  | 'desktop'
  | 'notify'
  | 'model'
  | 'voice'
  | 'deploy'
  | 'guardian'
  | 'service';

export type AIKKRuntimeEventLevel = 'info' | 'success' | 'warning' | 'error';

export interface AIKKRuntimeEvent {
  /** 事件 ID */
  id: string;
  /** 事件类型 */
  type: AIKKRuntimeEventType;
  /** 事件等级 */
  level: AIKKRuntimeEventLevel;
  /** 事件说明 */
  message: string;
  /** 事件时间 */
  time: number;
}

export interface AIKKRecentEventsRequest {
  /** 返回条数 */
  limit?: number;
}

export interface AIKKNotifyStatusResponse {
  /** 最近消息类型 */
  lastMessageType: AIKKNotifyType | string | null;
  /** 最近消息时间 */
  lastMessageTime: number | null;
  /** 最近错误 */
  error: string | null;
}

export interface AIKKNotificationSnapshot {
  /** 最近消息类型 */
  lastMessageType: AIKKNotifyType | string | null;
  /** 最近消息时间 */
  lastMessageTime: number | null;
  /** 最近错误 */
  lastError: string | null;
}

const DEFAULT_QUEUE_SNAPSHOT: AIKKChatQueueSnapshot = {
  running: false,
  pendingCount: 0,
  activeRequestId: null,
  lastSuccessAt: null,
  lastErrorAt: null,
  lastError: null,
};

const DEFAULT_NOTIFICATION_SNAPSHOT: AIKKNotificationSnapshot = {
  lastMessageType: null,
  lastMessageTime: null,
  lastError: null,
};

export class AIKKRuntimeStore {
  /** 单例实例 */
  private static instance: AIKKRuntimeStore;
  /** 队列快照 */
  private queueSnapshot: AIKKChatQueueSnapshot = DEFAULT_QUEUE_SNAPSHOT;
  /** 通知桥快照 */
  private notificationSnapshot: AIKKNotificationSnapshot = DEFAULT_NOTIFICATION_SNAPSHOT;
  /** 最近事件 */
  private recentEvents: AIKKRuntimeEvent[] = [];

  private constructor() {}

  /** 获取单例实例 */
  static getInstance(): AIKKRuntimeStore {
    if (!AIKKRuntimeStore.instance) {
      AIKKRuntimeStore.instance = new AIKKRuntimeStore();
    }
    return AIKKRuntimeStore.instance;
  }

  /** 获取队列快照 */
  getQueueSnapshot(): AIKKChatQueueSnapshot {
    return this.queueSnapshot;
  }

  /** 更新队列快照 */
  setQueueSnapshot(snapshot: AIKKChatQueueSnapshot): AIKKChatQueueSnapshot {
    this.queueSnapshot = snapshot;
    return this.queueSnapshot;
  }

  /** 获取通知桥快照 */
  getNotificationSnapshot(): AIKKNotificationSnapshot {
    return this.notificationSnapshot;
  }

  /** 更新通知桥快照 */
  setNotificationSnapshot(snapshot: AIKKNotificationSnapshot): AIKKNotificationSnapshot {
    this.notificationSnapshot = snapshot;
    return this.notificationSnapshot;
  }

  /** 追加最近事件 */
  addEvent(event: Omit<AIKKRuntimeEvent, 'id' | 'time'> & { time?: number }): AIKKRuntimeEvent[] {
    const time = event.time ?? Date.now();
    const nextEvent: AIKKRuntimeEvent = {
      ...event,
      id: `${event.type}-${time}-${Math.random().toString(16).slice(2)}`,
      time,
    };
    this.recentEvents = [nextEvent, ...this.recentEvents].slice(0, 50);
    return this.recentEvents;
  }

  /** 获取最近事件 */
  getRecentEvents(limit = 20): AIKKRuntimeEvent[] {
    const safeLimit = Math.min(Math.max(Math.floor(limit), 1), 50);
    return this.recentEvents.slice(0, safeLimit);
  }
}
